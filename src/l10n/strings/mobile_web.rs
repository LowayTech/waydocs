//! 手机与网页: the Chinese key, then 繁體中文, 日本語, 한국어, Français, Español, العربية, Türkçe, Tiếng Việt
//! ("" where there is none yet: English shows). `python3 tools/l10n/keys.py --missing ja` lists what is left.
pub(super) const STRINGS: &[super::Row] = &[
    ("取消置顶", ["取消釘選", "ピン留めを外す", "고정 해제", "Désépingler", "Dejar de fijar", "إلغاء التثبيت", "Sabitlemeyi Kaldır", "Bỏ ghim"]),
    ("内部存储 › Documents › Waydocs", ["內部儲存空間 › Documents › Waydocs", "内部ストレージ › Documents › Waydocs", "내부 저장소 › Documents › Waydocs", "Stockage interne › Documents › Waydocs", "Almacenamiento interno › Documents › Waydocs", "وحدة التخزين الداخلية › Documents › Waydocs", "Dahili depolama › Documents › Waydocs", "Bộ nhớ trong › Documents › Waydocs"]),
    ("「文件」› Waydocs", ["「檔案」› Waydocs", "「ファイル」› Waydocs", "파일 › Waydocs", "Fichiers › Waydocs", "Archivos › Waydocs", "الملفات › Waydocs", "Dosyalar › Waydocs", "Tệp › Waydocs"]),
];
