use std::path::{Path, PathBuf};

pub const DESKTOP_FILE: &str = "nota-url-handler.desktop";

pub const SCHEME: &str = "nota";

pub fn desktop_surface_item_content(exe: &Path) -> String {
    format!(
        "[Desktop Entry]\n\
         Type=Application\n\
         Name=Nota\n\
         Comment=Open Markdown notes in Nota\n\
         Exec=\"{}\" %u\n\
         Terminal=false\n\
         NoDisplay=true\n\
         Categories=Utility;\n\
         MimeType=x-scheme-handler/{SCHEME};\n",
        exe.display()
    )
}

pub fn desktop_surface_item_path() -> crate::error::Result<PathBuf> {
    let data_directory_value = dirs::data_dir().ok_or(crate::error::NotaError::NoHomeDir)?;
    Ok(data_directory_value.join("applications").join(DESKTOP_FILE))
}

pub fn need_middle_write(existing_content: Option<&str>, new: &str) -> bool {
    match existing_content {
        Some(s) => s != new,
        None => true,
    }
}

pub fn close_link_args() -> Vec<String> {
    vec![
        "default".to_owned(),
        DESKTOP_FILE.to_owned(),
        format!("x-scheme-handler/{SCHEME}"),
    ]
}

pub fn install_url_scheme_handler() {
    match register_url_scheme() {
        Ok(()) => {}
        Err(e) => {
            crate::debug_log!("[nota] failed to register nota:// handler (startup continues): {e}")
        }
    }
}

fn register_url_scheme() -> crate::error::Result<()> {
    use crate::error::NotaError;

    let exe = std::env::current_exe()
        .map_err(|e| NotaError::Other(format!("Could not determine the executable path: {e}")))?;
    let wanted_content = desktop_surface_item_content(&exe);
    let target_3 = desktop_surface_item_path()?;

    let existing_content = std::fs::read_to_string(&target_3).ok();
    if !need_middle_write(existing_content.as_deref(), &wanted_content) {
        return Ok(());
    }

    if let Some(service) = target_3.parent() {
        crate::paths::ensure_dir(service)?;
    }
    std::fs::write(&target_3, wanted_content).map_err(|e| NotaError::Write {
        path: target_3.clone(),
        source: e,
    })?;
    crate::debug_log!("[nota] wrote desktop entry {}", target_3.display());

    match crate::proc::background_command("xdg-mime")
        .args(close_link_args())
        .status()
    {
        Ok(state) if state.success() => {
            crate::debug_log!("[nota] associated nota:// with {DESKTOP_FILE}")
        }
        Ok(state) => crate::debug_log!(
            "[nota] xdg-mime exited with {:?}; association failed",
            state.code()
        ),
        Err(e) => crate::debug_log!(
            "[nota] could not start xdg-mime ({e}); desktop entry written without association"
        ),
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desktop_entry_registers_nota_scheme() {
        let text = desktop_surface_item_content(Path::new("/usr/bin/nota"));
        assert!(
            text.contains("MimeType=x-scheme-handler/nota;"),
            "认不认这个协议全靠这一行"
        );
        assert!(
            text.contains("Exec=\"/usr/bin/nota\" %u"),
            "怎么起、参数放哪儿"
        );
        assert!(text.starts_with("[Desktop Entry]\n"), "第一行必须是组名");
        assert!(
            text.contains("Type=Application"),
            "少了它不少桌面环境直接不认这个文件"
        );
    }

    #[test]
    fn desktop_entry_quotes_executable() {
        let text = desktop_surface_item_content(Path::new("/opt/my apps/nota"));
        assert!(text.contains("Exec=\"/opt/my apps/nota\" %u"));
    }

    #[test]
    fn desktop_entry_uses_single_url_placeholder() {
        let text = desktop_surface_item_content(Path::new("/usr/bin/nota"));
        assert!(
            text.contains(" %u\n"),
            "占位符后面那一行是我们自己的换行，用来钉住它没被写成别的"
        );
        assert!(!text.contains("%U"));
    }

    #[test]
    fn desktop_entry_rewrites_only_when_changed() {
        let text = desktop_surface_item_content(Path::new("/usr/bin/nota"));
        assert!(!need_middle_write(Some(&text), &text));
        assert!(need_middle_write(None, &text), "没有这一份，要写");
        assert!(
            need_middle_write(Some("[Desktop Entry]\nName=别的\n"), &text),
            "别人占了这个名字也要改写它（那是我们自己的文件名，见文件头）"
        );
    }

    #[test]
    fn xdg_mime_args_keep_default_after_set() {
        let arguments_value = close_link_args();
        assert_eq!(arguments_value[0], "default");
        assert_eq!(arguments_value[1], DESKTOP_FILE);
        assert_eq!(arguments_value[2], "x-scheme-handler/nota");
    }

    #[test]
    fn cli_recognizes_nota_links() {
        assert_eq!(SCHEME, "nota");
        assert!(crate::cli::is_nota_link(&format!(
            "{SCHEME}://open?path=%2Ftmp%2Fa.md"
        )));
    }
}
