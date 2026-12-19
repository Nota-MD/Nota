#!/usr/bin/env node

import { generateUpdateKeyPair } from "./update-signing.mjs";

const pair = generateUpdateKeyPair();

console.log("GitHub repository variable NOTA_APP_UPDATE_PUBLIC_KEY:");
console.log(pair.publicKey);
console.log("");
console.log("GitHub Actions secret NOTA_APP_UPDATE_PRIVATE_KEY:");
console.log(pair.privateKey);
