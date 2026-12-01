use serde::{Deserialize, Serialize};
#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Section {
    pub id: String,
    pub name: String,
    pub color: String,
    pub position: i64,
    pub is_visible: bool,
    pub created_at: String,
    pub updated_at: String,
}
#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Portrait {
    pub id: String,
    pub tag_ids: Vec<String>,
    pub section_id: String,
    pub display_name: String,
    pub thumbnail_path: Option<String>,
    pub linked_folder_path: Option<String>,
    pub notes: String,
    pub sort_order: i64,
    pub last_folder_status: Option<String>,
    pub last_opened_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}
#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PortraitInput {
    pub id: Option<String>,
    #[serde(default)]
    pub tag_ids: Option<Vec<String>>,
    pub section_id: String,
    pub display_name: String,
    pub linked_folder_path: Option<String>,
    pub notes: String,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub pages: Vec<crate::catalogue_pages::CataloguePage>,
    pub workspace: crate::tools::WorkspaceSnapshot,
    pub sections: Vec<Section>,
    pub portraits: Vec<Portrait>,
    pub tags: crate::tags::TagSnapshot,
    pub theme_pages: Vec<crate::theme_pages::ThemePage>,
    pub settings: std::collections::HashMap<String, serde_json::Value>,
}
