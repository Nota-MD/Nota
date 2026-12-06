use super::*;

#[test]
fn matches_duplicate_words_to_original_indexes() {
    let word_list: Vec<String> = ["helo", "hello", "wrold", "hello"]
        .iter()
        .map(|s| s.to_string())
        .collect();

    let out = pair_return_lower_table(&word_list, "helo\nwrold\n");
    assert_eq!(out, vec![0, 2]);
}

#[test]
fn matches_repeated_words_by_index() {
    let word_list: Vec<String> = ["helo", "x", "helo"]
        .iter()
        .map(|s| s.to_string())
        .collect();

    assert_eq!(
        pair_return_lower_table(&word_list, "helo\nhelo\n"),
        vec![0, 2]
    );
}

#[test]
fn empty_word_list_returns_empty() {
    let word_list: Vec<String> = vec!["hello".to_string()];
    assert!(pair_return_lower_table(&word_list, "").is_empty());
    assert!(pair_return_lower_table(&word_list, "   \n\n").is_empty());
}

#[test]
fn parses_ispell_suggestions() {
    let data_out = "@(#) International Ispell Version 3.2.06\n\
                 & helo 5 0: hello, halo, help, hell, hero\n\
                 * ok\n";
    assert_eq!(
        from_check_one_data_out_inner_port(data_out),
        ["hello", "halo", "help", "hell", "hero"]
            .iter()
            .map(|s| s.to_string())
            .collect::<Vec<String>>()
    );

    assert!(from_check_one_data_out_inner_port("* ok\n").is_empty());
}

#[test]
fn missing_dictionary_error_mentions_package() {
    let render = each_has_current_word_point_render("zh_CN");

    assert!(render.contains("zh_CN"), "{render}");

    assert!(
        render.contains("hunspell-zh_CN"),
        "少了装系统包那条：{render}"
    );
    assert!(
        render.to_lowercase().contains("zip"),
        "少了导入那条：{render}"
    );
    assert!(
        render.contains("dictionaries"),
        "少了拷进目录那条：{render}"
    );

    assert!(!render.contains("拼错"), "{render}");
}

#[test]
fn ignores_user_and_ignored_words() {
    let word_list: Vec<String> = ["hello", "Nota", "foobarbaz", "world"]
        .iter()
        .map(|s| s.to_string())
        .collect();
    let use_call: HashSet<String> = ["nota".to_string()].into_iter().collect();
    let call_ignore: HashSet<String> = ["foobarbaz".to_string()].into_iter().collect();
    let pending_check = need_real_check(&word_list, &use_call, &call_ignore);

    assert_eq!(pending_check, vec![(0, "hello"), (3, "world")]);
}

#[test]
fn normalize_dictionary_name_trims_and_lowercases() {
    let word_list: Vec<String> = vec!["Nota".to_string()];
    let use_call: HashSet<String> = ["nota".to_string()].into_iter().collect();
    assert!(need_real_check(&word_list, &use_call, &HashSet::new()).is_empty());

    assert_eq!(normalize_dictionary_name("NOTA"), "nota");
    assert_eq!(normalize_dictionary_name("  Nota  "), "nota");
}

#[cfg(unix)]
#[test]
fn backend_reports_spelling_suggestions() {
    use std::os::unix::fs::PermissionsExt;
    let directory_2 = std::env::temp_dir().join(format!("nota-spell-test-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&directory_2);
    std::fs::create_dir_all(&directory_2).unwrap();
    let add = directory_2.join("enchant-2");
    std::fs::write(
        &add,



        "#!/bin/sh\ncase \"$3\" in\n  -l) cat >/dev/null; printf 'helo\\n'; ;;\n  -a) cat >/dev/null; printf '& helo 2 0: hello, halo\\n'; ;;\nesac\n",
    )
    .unwrap();
    std::fs::set_permissions(&add, std::fs::Permissions::from_mode(0o755)).unwrap();

    let program_2: &'static str = Box::leak(add.display().to_string().into_boxed_str());

    let after_segment = CommandLineBackend {
        program_2,
        dictionaries_directory: None,
    };
    let word_list: Vec<String> = ["helo", "hello"].iter().map(|s| s.to_string()).collect();
    assert_eq!(after_segment.check_2("en_US", &word_list), Some(vec![0]));
    assert_eq!(
        after_segment.check_one("en_US", "helo"),
        ["hello", "halo"]
            .iter()
            .map(|s| s.to_string())
            .collect::<Vec<String>>()
    );
    let _ = std::fs::remove_dir_all(&directory_2);
}

#[test]
fn resolves_dictionary_by_language_name() {
    let temp_2 = std::env::temp_dir().join(format!("nota-dicts-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&temp_2);
    std::fs::create_dir_all(&temp_2).unwrap();
    std::fs::write(temp_2.join("en_US.dic"), b"2\nhello\nworld\n").unwrap();
    std::fs::write(temp_2.join("en_US.aff"), b"SET UTF-8\n").unwrap();
    let pending = CommandLineBackend {
        program_2: "enchant-2",
        dictionaries_directory: Some(temp_2.clone()),
    };

    assert_eq!(
        pending.word_point_args("en_US"),
        temp_2.join("en_US").display().to_string()
    );

    assert_eq!(pending.word_point_args("zh_CN"), "zh_CN");
    let not_pending = CommandLineBackend {
        program_2: "enchant-2",
        dictionaries_directory: None,
    };
    assert_eq!(not_pending.word_point_args("en_US"), "en_US");
    let _ = std::fs::remove_dir_all(&temp_2);
}
