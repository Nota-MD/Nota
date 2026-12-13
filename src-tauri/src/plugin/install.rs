use super::*;

impl PluginHost {
    pub fn install_2(&mut self, source_2: &Path) -> Result<String> {
        use package::{load_plugin_package, MANIFEST_FILE};

        if !source_2.exists() {
            return Err(NotaError::other(format!(
                "File or directory not found: {}",
                source_2.display()
            )));
        }
        let package = load_plugin_package(source_2)?;

        let manifest_text = package.find(MANIFEST_FILE).ok_or_else(|| {
            NotaError::other(
                "The package does not contain `plugin.toml` and is not an extension package"
                    .to_owned(),
            )
        })?;

        let dictionaries_directory = crate::paths::user_plugins_dir()?;
        if !dictionaries_directory.is_dir() {
            crate::paths::ensure_dir(&dictionaries_directory)?;
        }

        let temp_2 =
            dictionaries_directory.join(format!(".partial-install-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&temp_2);
        crate::paths::ensure_dir(&temp_2)?;
        let temp_manifest = temp_2.join(MANIFEST_FILE);
        std::fs::write(&temp_manifest, manifest_text).map_err(|source| NotaError::Write {
            path: temp_manifest.clone(),
            source,
        })?;

        match self.install_check_complete_at_half(&package, &temp_2) {
            Ok((id, target_3, boundary)) => {
                self.install_record_and_load(&id, &target_3, &package, boundary)?;
                Ok(id)
            }
            Err(e) => {
                let _ = std::fs::remove_dir_all(&temp_2);
                Err(e)
            }
        }
    }

    fn install_check_complete_at_half(
        &mut self,
        package: &package::Package,
        temp_2: &Path,
    ) -> Result<(String, PathBuf, Signature)> {
        use package::{TrustStore, MANIFEST_FILE};

        let manifest_2 = Manifest::load(&temp_2.join(MANIFEST_FILE))?;
        let id = manifest_2.meta.id.clone();

        if let Some(expand) = self.expand_prompt(&id) {
            return Err(NotaError::other(format!(
                "Extension `{id}` conflicts with installed extension `{expand}` on the same event channel; choose another extension ID."
            )));
        }

        let installed_signer = self
            .installed
            .record(&id)
            .and_then(|record| record.key_id.clone());
        let store = TrustStore::load();
        let boundary = package.validate_before(&store)?;
        validate_signer_continuity(
            &id,
            package.before_name.as_ref(),
            installed_signer.as_deref(),
        )?;

        extract_package_files(package, temp_2)?;
        let dictionaries_directory = crate::paths::user_plugins_dir()?;
        let target_3 = dictionaries_directory.join(crate::paths::safe_filename(&id));
        replace_directory_atomically(temp_2, &target_3)?;
        Ok((id, target_3, boundary))
    }

    fn install_record_and_load(
        &mut self,
        id: &str,
        target_3: &Path,
        package: &package::Package,
        boundary: Signature,
    ) -> Result<()> {
        let sig = package.before_name.as_ref();
        self.installed.record_install_source(
            id,
            InstallSource {
                boundary,
                key_id: sig.map(|s| installed::fingerprint(&s.public_key)),
                public_key: sig.map(|s| s.work_need_base64()),
            },
        )?;

        self.installed.set_enabled(id, true)?;

        let manifest_2 = Manifest::load(&target_3.join(package::MANIFEST_FILE))?;
        if let Some(i) = self.position_only(id) {
            self.plugins[i].unload();
            self.plugins.remove(i);
        }
        let ctx = self.upper_lower_text(id);
        self.plugins.push(if self.extensions_enabled {
            LuaPlugin::load(manifest_2, ctx)
        } else {
            LuaPlugin::disabled(manifest_2, &self.base.application_language)
        });
        self.plugins
            .sort_by(|a, b| a.manifest.meta.id.cmp(&b.manifest.meta.id));
        Ok(())
    }

    pub fn uninstall(&mut self, id: &str) -> Result<()> {
        let i = self
            .position_only(id)
            .ok_or_else(|| NotaError::other(format!("Extension not found: {id}")))?;
        let dir = self.plugins[i].manifest.dir.clone();
        if !is_inside_user_plugin_directory(&dir) {
            self.plugins[i].unload();
            self.receive_probe(id);
            self.installed.mark_removed(id)?;
            self.plugins.remove(i);
            return Ok(());
        }
        self.plugins[i].unload();

        self.receive_probe(id);
        std::fs::remove_dir_all(&dir)
            .map_err(|e| NotaError::other(format!("Could not delete `{}`: {e}", dir.display())))?;
        self.plugins.remove(i);
        self.installed.forget_plugin(id)?;
        Ok(())
    }

    pub fn trust_2(&mut self, id: &str) -> Result<()> {
        let (key_id, work_need, name_2) = {
            let r = self.installed.record(id).ok_or_else(|| {
                NotaError::other(format!(
                    "No source record exists for `{id}`; it is probably built in"
                ))
            })?;
            let name_2 = self
                .get(id)
                .map(|p| p.manifest.meta.name.clone())
                .unwrap_or_else(|| id.to_owned());
            match (r.key_id.clone(), r.public_key.clone()) {
                (Some(k), Some(p)) => (k, p, name_2),

                _ => {
                    return Err(NotaError::other(format!(
                        "The package for `{id}` has no signature block or trusted key"
                    )))
                }
            }
        };
        package::TrustStore::load().insert(&key_id, &name_2, &work_need)?;
        self.installed.record_install_source(
            id,
            InstallSource {
                boundary: Signature::Verified,
                key_id: Some(key_id),
                public_key: Some(work_need),
            },
        )?;
        Ok(())
    }

    pub fn trust_records(&self) -> Vec<TrustRecord> {
        package::TrustStore::load()
            .entries()
            .into_iter()
            .map(|(key_id, name, added_at)| TrustRecord {
                key_id,
                name,
                added_at,
            })
            .collect()
    }

    pub fn revoke_trust(&mut self, key_id: &str) -> Result<bool> {
        package::TrustStore::load().remove(key_id)
    }
}

fn validate_signer_continuity(
    id: &str,
    signature: Option<&package::PackageSignature>,
    installed_signer: Option<&str>,
) -> Result<()> {
    let Some(expected) = installed_signer else {
        return Ok(());
    };
    let Some(signature) = signature else {
        return Err(NotaError::other(format!(
            "Extension `{id}` was installed with signing key `{expected}`; an unsigned replacement is not allowed"
        )));
    };
    let actual = installed::fingerprint(&signature.public_key);
    if actual != expected {
        return Err(NotaError::other(format!(
            "Extension `{id}` was installed with signing key `{expected}`, but the replacement is signed by `{actual}`"
        )));
    }
    Ok(())
}

pub(super) fn is_inside_user_plugin_directory(dir: &Path) -> bool {
    crate::paths::user_plugins_dir()
        .map(|dictionaries_directory| {
            !dictionaries_directory.as_os_str().is_empty()
                && dir.starts_with(&dictionaries_directory)
        })
        .unwrap_or(false)
}

fn extract_package_files(package: &package::Package, target_2: &Path) -> Result<()> {
    for f in &package.files_2 {
        let land = package::spell_target(target_2, &f.path_3);
        if let Some(service) = land.parent() {
            crate::paths::ensure_dir(service)?;
        }
        std::fs::write(&land, &f.content_2)
            .map_err(|source| NotaError::Write { path: land, source })?;
    }
    Ok(())
}

fn replace_directory_atomically(temp_2: &Path, target_3: &Path) -> Result<()> {
    let old = match target_3.parent() {
        Some(service) => service.join(format!(".old-{}", std::process::id())),
        None => {
            return Err(NotaError::other(format!(
                "Destination has no parent directory: {}",
                target_3.display()
            )))
        }
    };
    let _ = std::fs::remove_dir_all(&old);

    let move_start_passed = if target_3.exists() {
        std::fs::rename(target_3, &old).map_err(|e| {
            NotaError::other(format!(
                "Could not move the existing `{}` aside: {e}",
                target_3.display()
            ))
        })?;
        true
    } else {
        false
    };

    if let Err(e) = std::fs::rename(temp_2, target_3) {
        if move_start_passed {
            let _ = std::fs::rename(&old, target_3);
        }
        return Err(NotaError::other(format!(
            "Could not install to `{}`: {e}",
            target_3.display()
        )));
    }
    if move_start_passed {
        let _ = std::fs::remove_dir_all(&old);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn signing_material(byte: u8) -> package::PackageSignature {
        package::PackageSignature {
            algorithm: "ed25519".to_owned(),
            key_id: String::new(),
            public_key: [byte; 32],
            signature: [byte; 64],
            signed_at: "2026-12-06".to_owned(),
        }
    }

    #[test]
    fn signed_replacement_must_keep_the_installed_signer() {
        let first = signing_material(1);
        let first_id = installed::fingerprint(&first.public_key);
        assert!(validate_signer_continuity("nota.test", Some(&first), Some(&first_id)).is_ok());

        let second = signing_material(2);
        let error =
            validate_signer_continuity("nota.test", Some(&second), Some(&first_id)).unwrap_err();
        assert!(error.to_string().contains("replacement is signed by"));
    }

    #[test]
    fn signed_install_cannot_be_replaced_by_an_unsigned_package() {
        let error =
            validate_signer_continuity("nota.test", None, Some("0123456789abcdef")).unwrap_err();
        assert!(error.to_string().contains("unsigned replacement"));
    }

    #[test]
    fn unsigned_install_can_transition_to_signed_on_the_next_install() {
        let signed = signing_material(1);
        assert!(validate_signer_continuity("nota.test", Some(&signed), None).is_ok());
    }

    fn check_directory(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("nota-plugin-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn replaces_directory_atomically() {
        let root_2 = check_directory("搬成功");
        let target_3 = root_2.join("a.b");
        std::fs::create_dir_all(&target_3).unwrap();
        std::fs::write(target_3.join("plugin.toml"), "旧的").unwrap();

        let temp_2 = root_2.join(".装到一半");
        std::fs::create_dir_all(&temp_2).unwrap();
        std::fs::write(temp_2.join("plugin.toml"), "新的").unwrap();

        replace_directory_atomically(&temp_2, &target_3).unwrap();

        assert_eq!(
            std::fs::read_to_string(target_3.join("plugin.toml")).unwrap(),
            "新的"
        );
        assert!(!temp_2.exists(), "临时目录该被搬走了");
        let click_2: Vec<_> = std::fs::read_dir(&root_2)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| n.starts_with('.'))
            .collect();
        assert!(click_2.is_empty(), "留下了点开头的渣：{click_2:?}");

        let _ = std::fs::remove_dir_all(&root_2);
    }

    #[test]
    fn install_directory_with_new_plugin() {
        let root_2 = check_directory("搬全新");
        let target_3 = root_2.join("a.b");
        let temp_2 = root_2.join(".装到一半");
        std::fs::create_dir_all(&temp_2).unwrap();
        std::fs::write(temp_2.join("main.lua"), "return {}").unwrap();

        replace_directory_atomically(&temp_2, &target_3).unwrap();
        assert!(target_3.join("main.lua").is_file());

        let _ = std::fs::remove_dir_all(&root_2);
    }

    #[test]
    fn failed_install_preserves_existing_plugin() {
        let root_2 = check_directory("搬失败");
        let target_3 = root_2.join("a.b");
        std::fs::create_dir_all(&target_3).unwrap();
        std::fs::write(target_3.join("plugin.toml"), "旧的").unwrap();

        let temp_2 = root_2.join(".装到一半");

        let err = replace_directory_atomically(&temp_2, &target_3).unwrap_err();
        assert!(
            err.to_string().contains("Could not install to"),
            "unexpected error: {err}"
        );
        assert_eq!(
            std::fs::read_to_string(target_3.join("plugin.toml")).unwrap(),
            "旧的",
            "回滚没做：原来那个拓展被弄没了"
        );

        let _ = std::fs::remove_dir_all(&root_2);
    }

    #[test]
    fn writes_package_with_nested_case_sensitive_paths() {
        let root_2 = check_directory("写包");
        let package = package::Package {
            files_2: vec![
                package::PackageFile {
                    path_3: "plugin.toml".to_owned(),
                    content_2: b"[plugin]".to_vec(),
                },
                package::PackageFile {
                    path_3: "lua/工具/大小写.lua".to_owned(),
                    content_2: b"return {}".to_vec(),
                },
            ],
            before_name: None,
        };

        extract_package_files(&package, &root_2).unwrap();
        assert!(root_2.join("lua/工具/大小写.lua").is_file());

        let _ = std::fs::remove_dir_all(&root_2);
    }
}
