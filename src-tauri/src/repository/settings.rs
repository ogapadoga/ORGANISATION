//! Approved catalogue preferences, separate from transactional storage.
//! Callers retain the existing validation/write order and rollback boundary.
use super::DbResult;
use crate::models::Section;
use serde_json::Value;

pub(super) fn validate_sections(sections: &[Section]) -> DbResult<()> {
    for section in sections {
        validate_column(&section.name, &section.color)?;
    }
    Ok(())
}

pub(crate) fn validate_column(name: &str, color: &str) -> DbResult<()> {
    if name.trim().is_empty() || name.trim().chars().count() > 40 || !is_hex_colour(color) {
        return Err("Use category names (1–40 characters) and valid colours.".into());
    }
    Ok(())
}

pub(super) fn validate_value(key: &str, value: &Value) -> DbResult<()> {
    let valid = match key {
        "portrait_size" => value.as_i64().is_some_and(|v| (1..=1600).contains(&v)),
        key if key
            .strip_prefix("portrait_columns_")
            .or_else(|| key.strip_prefix("portrait_focus_columns_"))
            .is_some_and(crate::catalogue_pages::valid_section_id) =>
        {
            value.is_null() || value.as_i64().is_some_and(|v| (1..=24).contains(&v))
        }
        "sidebar_collapsed" => value.is_boolean(),
        "sidebar_width" => value.as_i64().is_some_and(|v| (180..=420).contains(&v)),
        "navigator_visible" => value.is_boolean(),
        "navigator_width" => value.as_i64().is_some_and(|v| (180..=360).contains(&v)),
        "ui_theme" => matches!(value.as_str(), Some("light" | "dark")),
        "show_folder_action" => value.is_boolean(),
        "catalogue_display" => value == "cards" || value == "wall",
        "momentum_enabled" => value.is_boolean(),
        "momentum_speed" | "momentum_max_speed" => {
            value.as_i64().is_some_and(|v| (25..=300).contains(&v))
        }
        "momentum_deceleration" => value.as_i64().is_some_and(|v| (10..=100).contains(&v)),
        "tag_chip_visibility" => ["hide", "first", "three", "all"]
            .iter()
            .any(|v| value == *v),
        "tags_hub_sort" => ["manual", "name", "count", "updated"]
            .iter()
            .any(|v| value == *v),
        "tags_show_source" => value.is_boolean(),
        "tag_view_preferences" => valid_tag_views(value),
        "ui_palette" => value.as_str() == Some("minimal"),
        "appearance_font_pairing" => value
            .as_str()
            .is_some_and(|v| ["spartan-manrope", "custom"].contains(&v)),
        "appearance_heading_font" => value
            .as_str()
            .is_some_and(|v| ["spartan", "playfair", "tenez", "bodoni", "georgia"].contains(&v)),
        "portrait_name_font" => valid_portrait_font(value),
        "appearance_body_font" => value
            .as_str()
            .is_some_and(|v| ["manrope", "inter", "segoe"].contains(&v)),
        "thumbnail_overlay_enabled" => value.is_boolean(),
        "thumbnail_overlay_colour" => value.as_str().is_some_and(is_hex_colour),
        "thumbnail_overlay_strength" => value.as_i64().is_some_and(|v| (0..=100).contains(&v)),
        "thumbnail_corner_radius" => value.as_i64().is_some_and(|v| (0..=32).contains(&v)),
        "thumbnail_shadow" => value.as_i64().is_some_and(|v| (0..=30).contains(&v)),
        "boards_name" => value
            .as_str()
            .is_some_and(|v| !v.trim().is_empty() && v.chars().count() <= 40),
        "boards_sort" => value == "updated" || value == "manual" || value == "title",
        "backup_schedule" => ["off", "daily", "weekly", "changes"]
            .iter()
            .any(|schedule| value == *schedule),
        "backup_retention" => value
            .as_i64()
            .is_some_and(|count| (1..=30).contains(&count)),
        "active_catalogue_page" => value
            .as_str()
            .is_some_and(crate::catalogue_pages::valid_page_id),
        "last_view_mode" => value == "all" || value == "focus",
        "last_focused_section_id" => {
            value.is_null()
                || value
                    .as_str()
                    .is_some_and(crate::catalogue_pages::valid_section_id)
        }
        _ => false,
    };
    if !valid {
        return Err("Invalid catalogue setting.".into());
    }
    Ok(())
}

fn valid_portrait_font(value: &Value) -> bool {
    use base64::Engine;
    if value.is_null() {
        return true;
    }
    let Some(font) = value.as_object() else {
        return false;
    };
    let (Some(name), Some(data)) = (
        font.get("name").and_then(Value::as_str),
        font.get("data").and_then(Value::as_str),
    ) else {
        return false;
    };
    let lower = name.to_ascii_lowercase();
    if font.len() != 2
        || name.len() > 1024
        || !(lower.ends_with(".ttf") || lower.ends_with(".otf"))
        || data.len() > (5 * 1024 * 1024_usize).div_ceil(3) * 4
    {
        return false;
    }
    let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(data) else {
        return false;
    };
    if bytes.len() < 12
        || bytes.len() > 5 * 1024 * 1024
        || ![&b"\0\x01\0\0"[..], &b"OTTO"[..], &b"true"[..]].contains(&&bytes[..4])
    {
        return false;
    }
    let tables = u16::from_be_bytes([bytes[4], bytes[5]]) as usize;
    if tables == 0 || 12 + tables * 16 > bytes.len() {
        return false;
    }
    bytes[12..12 + tables * 16].chunks_exact(16).all(|table| {
        let offset = u32::from_be_bytes(table[8..12].try_into().unwrap()) as u64;
        let length = u32::from_be_bytes(table[12..16].try_into().unwrap()) as u64;
        offset + length <= bytes.len() as u64
    })
}

fn is_hex_colour(value: &str) -> bool {
    value.len() == 7
        && value.starts_with('#')
        && value[1..].bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn valid_tag_views(value: &Value) -> bool {
    value.as_object().is_some_and(|views| {
        views.len() <= 10_000
            && views
                .iter()
                .all(|(id, view)| uuid::Uuid::parse_str(id).is_ok() && valid_tag_view(view))
    })
}

fn valid_tag_view(value: &Value) -> bool {
    value.as_object().is_some_and(|view| {
        view.len() <= 2
            && view.iter().all(|(key, value)| match key.as_str() {
                "size" => value
                    .as_f64()
                    .is_some_and(|size| size.is_finite() && (72.0..=240.0).contains(&size)),
                "sort" => ["name", "reverse", "created", "updated", "column", "manual"]
                    .contains(&value.as_str().unwrap_or("")),
                _ => false,
            })
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::repository::Repository;
    use serde_json::json;

    #[test]
    fn portrait_font_rejects_invalid_data_and_preserves_saved_value() {
        use base64::Engine;
        let mut bytes = vec![0; 28];
        bytes[..4].copy_from_slice(b"OTTO");
        bytes[5] = 1;
        let value = json!({"name":"Example.OTF", "data":base64::engine::general_purpose::STANDARD.encode(&bytes)});
        assert!(validate_value("portrait_name_font", &value).is_ok());
        assert!(validate_value("portrait_name_font", &json!(null)).is_ok());
        for invalid in [
            json!({"name":"bad.ttf","data":"bad"}),
            json!({"name":"bad.woff","data":value["data"]}),
            json!({"name":"bad.ttf","data":"AAEAAA=="}),
        ] {
            assert!(validate_value("portrait_name_font", &invalid).is_err());
        }
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("db");
        let mut db = Repository::open(&path).unwrap();
        db.settings(
            vec![],
            [("portrait_name_font".into(), value.clone())].into(),
        )
        .unwrap();
        drop(db);
        assert_eq!(
            Repository::open(&path)
                .unwrap()
                .snapshot()
                .unwrap()
                .settings["portrait_name_font"],
            value
        );
    }

    #[test]
    fn scalar_limits_reject_wrong_types_and_preserve_each_inclusive_boundary() {
        for (key, minimum, maximum) in [
            ("portrait_size", 1, 1600),
            ("sidebar_width", 180, 420),
            ("navigator_width", 180, 360),
            ("momentum_speed", 25, 300),
            ("momentum_max_speed", 25, 300),
            ("momentum_deceleration", 10, 100),
            ("thumbnail_overlay_strength", 0, 100),
            ("thumbnail_corner_radius", 0, 32),
            ("thumbnail_shadow", 0, 30),
            ("backup_retention", 1, 30),
        ] {
            for accepted in [json!(minimum), json!(maximum)] {
                assert!(validate_value(key, &accepted).is_ok(), "{key}: {accepted}");
            }
            for rejected in [
                json!(minimum - 1),
                json!(maximum + 1),
                json!(minimum as f64 + 0.5),
                json!(minimum.to_string()),
                json!(null),
                json!(true),
                json!({}),
            ] {
                assert_eq!(
                    validate_value(key, &rejected).unwrap_err(),
                    "Invalid catalogue setting.",
                    "{key}: {rejected}"
                );
            }
        }
        for key in [
            "portrait_columns_blush",
            "portrait_columns_powder",
            "portrait_columns_cream",
            "portrait_focus_columns_blush",
            "portrait_focus_columns_powder",
            "portrait_focus_columns_cream",
        ] {
            for accepted in [json!(null), json!(1), json!(24)] {
                assert!(validate_value(key, &accepted).is_ok(), "{key}: {accepted}");
            }
            for rejected in [json!(0), json!(25), json!(1.5), json!("6"), json!(false)] {
                assert!(validate_value(key, &rejected).is_err(), "{key}: {rejected}");
            }
        }
    }

    #[test]
    fn booleans_enumerations_and_unknown_keys_remain_closed_allowlists() {
        for key in [
            "sidebar_collapsed",
            "navigator_visible",
            "show_folder_action",
            "momentum_enabled",
            "tags_show_source",
            "thumbnail_overlay_enabled",
        ] {
            assert!(validate_value(key, &json!(false)).is_ok());
            assert!(validate_value(key, &json!(true)).is_ok());
            for rejected in [json!(null), json!(0), json!("true")] {
                assert!(validate_value(key, &rejected).is_err());
            }
        }
        let enumerations: &[(&str, &[&str])] = &[
            ("appearance_font_pairing", &["spartan-manrope", "custom"]),
            ("ui_palette", &["minimal"]),
            ("ui_theme", &["light", "dark"]),
            ("catalogue_display", &["cards", "wall"]),
            ("tag_chip_visibility", &["hide", "first", "three", "all"]),
            ("tags_hub_sort", &["manual", "name", "count", "updated"]),
            (
                "appearance_heading_font",
                &["spartan", "playfair", "tenez", "bodoni", "georgia"],
            ),
            ("appearance_body_font", &["manrope", "inter", "segoe"]),
            ("boards_sort", &["updated", "manual", "title"]),
            ("backup_schedule", &["off", "daily", "weekly", "changes"]),
            ("last_view_mode", &["all", "focus"]),
            ("last_focused_section_id", &["blush", "powder", "cream"]),
        ];
        for (key, choices) in enumerations {
            for choice in *choices {
                assert!(
                    validate_value(key, &json!(choice)).is_ok(),
                    "{key}: {choice}"
                );
            }
            for rejected in [json!("unrecognised"), json!(0), json!(true), json!([])] {
                assert!(validate_value(key, &rejected).is_err(), "{key}: {rejected}");
            }
        }
        assert!(validate_value("last_focused_section_id", &Value::Null).is_ok());
        for key in ["", "unknown", "portrait_size ", "Portrait_Size"] {
            assert_eq!(
                validate_value(key, &json!(96)).unwrap_err(),
                "Invalid catalogue setting."
            );
        }
    }

    #[test]
    fn collection_views_keep_uuid_keys_nested_allowlist_and_count_bound() {
        let id = uuid::Uuid::from_u128(1).to_string();
        for accepted in [
            json!({}),
            json!({"size":72}),
            json!({"size":240}),
            json!({"size":120.5,"sort":"manual"}),
        ] {
            assert!(validate_value("tag_view_preferences", &json!({id.clone():accepted})).is_ok());
        }
        for rejected in [
            json!(null),
            json!([]),
            json!({"size":71.9}),
            json!({"size":240.1}),
            json!({"size":"120"}),
            json!({"sort":"unknown"}),
            json!({"extra":true}),
            json!({"size":120,"sort":"name","extra":true}),
        ] {
            assert!(validate_value("tag_view_preferences", &json!({id.clone():rejected})).is_err());
        }
        assert!(validate_value("tag_view_preferences", &json!({"not-a-uuid":{}})).is_err());
        let mut views: serde_json::Map<String, Value> = (0..10_000)
            .map(|index| (uuid::Uuid::from_u128(index).to_string(), json!({})))
            .collect();
        assert!(valid_tag_views(&Value::Object(views.clone())));
        views.insert(uuid::Uuid::from_u128(10_000).to_string(), json!({}));
        assert!(!valid_tag_views(&Value::Object(views)));
    }

    #[test]
    fn text_limits_count_unicode_scalars_and_colours_remain_ascii_hex() {
        assert!(validate_value("boards_name", &json!("界".repeat(40))).is_ok());
        for name in [" ".into(), "界".repeat(41)] {
            assert!(validate_value("boards_name", &json!(name)).is_err());
        }
        for colour in ["#ABCDEF", "#a0b1c2", "#000000"] {
            assert!(validate_value("thumbnail_overlay_colour", &json!(colour)).is_ok());
        }
        for colour in ["#abc", "#abcdefg", "abcdefg", "#abcdeg", "#éabcd"] {
            assert!(validate_value("thumbnail_overlay_colour", &json!(colour)).is_err());
        }
    }

    #[test]
    fn invalid_preference_rolls_back_category_writes_and_other_preferences() {
        let directory = tempfile::tempdir().unwrap();
        let mut db = Repository::open(&directory.path().join("db")).unwrap();
        let before = serde_json::to_value(db.snapshot().unwrap()).unwrap();
        let mut sections = db.snapshot().unwrap().sections;
        sections[0].name = "Unsaved category".into();
        let result = db.settings(
            sections,
            [
                ("portrait_size".into(), json!(128)),
                ("unknown".into(), json!(true)),
            ]
            .into(),
        );
        assert_eq!(result.unwrap_err(), "Invalid catalogue setting.");
        assert_eq!(
            serde_json::to_value(db.snapshot().unwrap()).unwrap(),
            before
        );
    }

    #[test]
    fn category_validation_keeps_count_name_colour_and_identity_guards() {
        let directory = tempfile::tempdir().unwrap();
        let mut db = Repository::open(&directory.path().join("db")).unwrap();
        let original = db.snapshot().unwrap().sections;
        let before = serde_json::to_value(db.snapshot().unwrap()).unwrap();
        let mut accepted = original.clone();
        accepted[0].name = "界".repeat(40);
        assert!(validate_sections(&accepted).is_ok());
        for (name, colour) in [
            (" ".into(), "#abcdef"),
            ("界".repeat(41), "#abcdef"),
            ("Valid".into(), "#abécd"),
        ] {
            let mut invalid = original.clone();
            invalid[0].name = name;
            invalid[0].color = colour.into();
            assert_eq!(
                db.settings(invalid, Default::default()).unwrap_err(),
                "Use category names (1–40 characters) and valid colours."
            );
        }
        let mut extra = original.clone();
        extra.push(original[0].clone());
        assert!(db.settings(extra, Default::default()).is_err());
        let mut duplicate = original.clone();
        duplicate[1].id = duplicate[0].id.clone();
        assert_eq!(
            db.settings(duplicate, Default::default()).unwrap_err(),
            "The categories changed. Close this dialog and try again."
        );
        let mut unknown = original;
        unknown[0].name = "Rollback this rename".into();
        unknown[2].id = "unknown".into();
        assert_eq!(
            db.settings(unknown, Default::default()).unwrap_err(),
            "Unknown section."
        );
        assert_eq!(
            serde_json::to_value(db.snapshot().unwrap()).unwrap(),
            before
        );
    }
}
