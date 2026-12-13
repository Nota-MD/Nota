const path = require("node:path");
const { app, BrowserWindow } = require("electron");

app.commandLine.appendSwitch("disable-gpu");
app.commandLine.appendSwitch("no-sandbox");

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function waitForResult(window) {
  const deadline = Date.now() + 30_000;
  for (;;) {
    const result = await window.webContents.executeJavaScript(
      "window.__notaElectronResult ?? null",
    );
    if (result) return result;
    if (Date.now() > deadline) {
      throw new Error("Electron renderer did not report a result");
    }
    await sleep(100);
  }
}

app.whenReady().then(async () => {
  const window = new BrowserWindow({
    show: true,
    width: 1100,
    height: 760,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.webContents.on("console-message", (_event, details) => {
    if (details.level === "error") {
      console.error(`[renderer] ${details.message}`);
    }
  });
  window.webContents.on("render-process-gone", (_event, details) => {
    console.error(`Electron renderer exited: ${JSON.stringify(details)}`);
    app.exit(1);
  });

  try {
    await window.loadFile(path.join(__dirname, "renderer", "dist", "index.html"));
    const result = await waitForResult(window);
    console.log(JSON.stringify(result, null, 2));
    app.exit(result.passed ? 0 : 1);
  } catch (error) {
    console.error(error instanceof Error ? error.stack : String(error));
    app.exit(1);
  }
});
