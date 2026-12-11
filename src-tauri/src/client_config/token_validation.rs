// config/client.example.json 的模板占位串（"replace-with-desktop-profile-token (...)"）与内置
// "CHANGE_ME" 不是同一个字符串；用户直接照抄模板文件时，需识别模板占位符公共前缀。
// 此模块只负责纯 token 占位符校验，不参与 token 的读取或持久化。
pub(super) fn is_placeholder_token(token: &str) -> bool {
    let trimmed = token.trim();
    trimmed.is_empty()
        || trimmed == "CHANGE_ME"
        || trimmed.to_ascii_lowercase().starts_with("replace-with")
}

#[cfg(test)]
mod tests {
    use super::is_placeholder_token;

    #[test]
    fn placeholder_detection_covers_empty_whitespace_and_both_placeholder_styles() {
        assert!(is_placeholder_token(""));
        assert!(is_placeholder_token("   "));
        assert!(is_placeholder_token("CHANGE_ME"));
        assert!(is_placeholder_token(
            "replace-with-desktop-profile-token (emt_...; legacy admin secret still accepted)"
        ));
        assert!(is_placeholder_token("  CHANGE_ME  "));
        assert!(is_placeholder_token(" Replace-With-token "));
        assert!(!is_placeholder_token("emt_real_token_value"));
    }
}
