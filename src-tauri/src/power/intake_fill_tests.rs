use super::*;
const W: u32 = 620;
const H: u32 = 800;
fn fixture() -> tempfile::TempDir {
    let p = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join("test-data/intake-bounded-fill/fixtures");
    fs::create_dir_all(&p).unwrap();
    tempfile::tempdir_in(p).unwrap()
}
fn state(root: &Path) -> AppState {
    fs::create_dir_all(root.join("thumbnails")).unwrap();
    AppState {
        root: root.into(),
        db: std::sync::Mutex::new(Repository::open(&root.join("catalogue.sqlite3"))),
        crops: Default::default(),
    }
}
fn entry(s: &AppState, batch: &str) -> String {
    s.with_db(|db| {
        db.conn
            .query_row(
                "SELECT id FROM intake_entries WHERE batch_id=?1",
                [batch],
                |r| r.get(0),
            )
            .map_err(db_error)
    })
    .unwrap()
}
fn count(s: &AppState) -> i64 {
    s.with_db(|db| {
        db.conn
            .query_row("SELECT COUNT(*) FROM portraits", [], |r| r.get(0))
            .map_err(db_error)
    })
    .unwrap()
}
#[test]
fn enclosing_crop_center_pixels_and_triangle_output() {
    for (w, h, cw, ch) in [
        (8192, 1, 1, 1),
        (1, 8192, 1, 2),
        (1, 1, 1, 1),
        (960, 540, 419, 540),
        (400, 4000, 400, 517),
        (512, 512, 397, 512),
        (620, 800, 620, 800),
    ] {
        let (x, y) = ((w - cw) / 2, (h - ch) / 2);
        let source = image::DynamicImage::ImageRgba8(image::RgbaImage::from_fn(w, h, |px, py| {
            if px >= x && px < x + cw && py >= y && py < y + ch {
                image::Rgba([30, 100, 200, 75])
            } else {
                image::Rgba([240, 0, 0, 255])
            }
        }));
        let before = source.to_rgba8();
        let crop = fill_source(&source, W, H);
        assert_eq!((crop.width(), crop.height()), (cw, ch));
        assert_eq!(
            crop.to_rgba8(),
            image::imageops::crop_imm(&before, x, y, cw, ch).to_image()
        );
        let output = crop
            .resize_to_fill(W, H, image::imageops::FilterType::Triangle)
            .to_rgba8();
        assert_eq!(output.dimensions(), (W, H));
        assert!(output.pixels().all(|p| p.0 == [30, 100, 200, 75]));
        assert_eq!(source.to_rgba8(), before);
    }
}
#[test]
fn bounded_intermediate_and_interpolation_evidence() {
    let dims = |w: u32, h: u32| {
        let r = (f64::from(W) / f64::from(w)).max(f64::from(H) / f64::from(h));
        (
            (f64::from(w) * r).round() as u64,
            (f64::from(h) * r).round() as u64,
        )
    };
    let mut rows = vec![];
    for (w, h) in [
        (8192, 1),
        (1, 8192),
        (1, 1),
        (960, 540),
        (400, 4000),
        (512, 512),
        (620, 800),
    ] {
        let source = image::DynamicImage::ImageRgba8(image::RgbaImage::from_fn(w, h, |x, y| {
            image::Rgba([
                (u64::from(x) * 255 / u64::from((w - 1).max(1))) as u8,
                (u64::from(y) * 255 / u64::from((h - 1).max(1))) as u8,
                128,
                90,
            ])
        }));
        let crop = fill_source(&source, W, H);
        let (iw, ih) = dims(crop.width(), crop.height());
        assert!(iw * ih <= 2 * u64::from(W) * u64::from(H));
        let (oldw, oldh) = dims(w, h);
        let mut row = serde_json::json!({"input":[w,h],"crop":[crop.width(),crop.height()],"intermediate":[iw,ih],"rgba8Bytes":iw*ih*4,"verticalRgba32fBytes":u64::from(crop.width())*ih*16,"oldPredictedPixels":oldw*oldh});
        if w > 1 && h > 1 {
            let old = source
                .resize_to_fill(W, H, image::imageops::FilterType::Triangle)
                .to_rgba8();
            let new = crop
                .resize_to_fill(W, H, image::imageops::FilterType::Triangle)
                .to_rgba8();
            let mut max = 0u8;
            let mut sum = 0u64;
            let mut changed = 0u64;
            for (a, b) in old.pixels().zip(new.pixels()) {
                assert_eq!(a[3], b[3]);
                if a != b {
                    changed += 1;
                }
                for c in 0..4 {
                    let d = a[c].abs_diff(b[c]);
                    max = max.max(d);
                    sum += u64::from(d);
                }
            }
            if (w, h) == (W, H) {
                assert_eq!(old, new);
            }
            row["comparison"] = serde_json::json!({"maxChannelDelta":max,"meanAbsoluteChannelDelta":sum as f64/(f64::from(W)*f64::from(H)*4.0),"changedPixels":changed,"alphaIdentical":true});
        }
        rows.push(row);
    }
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join("test-data/intake-bounded-fill");
    fs::create_dir_all(&dir).unwrap();
    fs::write(
        dir.join("work-interpolation.json"),
        serde_json::to_vec_pretty(&rows).unwrap(),
    )
    .unwrap();
}
#[test]
fn real_intake_extremes_and_normal_shapes_persist_exact_preview_and_journal() {
    for (w, h) in [
        (8192, 1),
        (1, 8192),
        (1, 1),
        (960, 540),
        (400, 4000),
        (512, 512),
        (620, 800),
    ] {
        let dir = fixture();
        let root = dir.path().join("app");
        let sources = dir.path().join("sources");
        fs::create_dir(&sources).unwrap();
        let path = sources.join("Generated.png");
        let source = image::RgbaImage::from_pixel(w, h, image::Rgba([20, 140, 80, 90]));
        source.save(&path).unwrap();
        let before = fs::read(&path).unwrap();
        let s = state(&root);
        let batch = scan(&s, sources.to_str().unwrap(), "blush", None).unwrap();
        let id = entry(&s, &batch);
        assert_eq!(process(&s, &id, false, false).unwrap(), "Imported.");
        assert_eq!(
            process(&s, &id, false, false).unwrap(),
            "Already processed."
        );
        assert_eq!(count(&s), 1);
        let(status,error,person,thumb,owned):(String,String,String,String,String)=s.with_db(|db|db.conn.query_row("SELECT e.status,e.error,e.portrait_id,p.thumbnail_path,c.source_path FROM intake_entries e JOIN portraits p ON p.id=e.portrait_id JOIN portrait_crops c ON c.portrait_id=p.id WHERE e.id=?1",[&id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?))).map_err(db_error)).unwrap();
        assert_eq!(status, "imported");
        assert!(error.is_empty());
        assert!(!person.is_empty());
        assert!(Path::new(&thumb).starts_with(&root));
        let preview = image::open(&thumb).unwrap().to_rgba8();
        assert_eq!(preview.dimensions(), (W, H));
        assert!(preview.pixels().all(|p| p.0 == [20, 140, 80, 90]));
        assert_eq!(image::open(owned).unwrap().to_rgba8(), source);
        assert_eq!(fs::read(&path).unwrap(), before);
        drop(s);
        let reopened = Repository::open(&root.join("catalogue.sqlite3")).unwrap();
        let persisted: (String, String) = reopened
            .conn
            .query_row(
                "SELECT status,portrait_id FROM intake_entries WHERE id=?1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(persisted, ("imported".into(), person));
    }
}
#[test]
fn changed_source_duplicate_review_and_retry_stay_protected() {
    let dir = fixture();
    let root = dir.path().join("app");
    let sources = dir.path().join("sources");
    fs::create_dir(&sources).unwrap();
    let path = sources.join("Generated.png");
    image::RgbaImage::from_pixel(8192, 1, image::Rgba([10, 100, 200, 90]))
        .save(&path)
        .unwrap();
    let before = fs::read(&path).unwrap();
    let s = state(&root);
    let batch = scan(&s, sources.to_str().unwrap(), "blush", None).unwrap();
    let id = entry(&s, &batch);
    image::RgbaImage::from_pixel(1, 8192, image::Rgba([200, 10, 10, 255]))
        .save(&path)
        .unwrap();
    assert!(process(&s, &id, false, false)
        .unwrap_err()
        .contains("changed after scan"));
    assert_eq!(count(&s), 0);
    fs::write(&path, &before).unwrap();
    process(&s, &id, false, false).unwrap();
    assert_eq!(count(&s), 1);
    let batch = scan(&s, sources.to_str().unwrap(), "blush", None).unwrap();
    let duplicate = entry(&s, &batch);
    assert!(process(&s, &duplicate, false, false)
        .unwrap_err()
        .contains("already exists"));
    assert_eq!(count(&s), 1);
    process(&s, &duplicate, false, true).unwrap();
    assert_eq!(count(&s), 2);
    process(&s, &duplicate, false, true).unwrap();
    assert_eq!(count(&s), 2);
    assert_eq!(fs::read(&path).unwrap(), before);
}
#[test]
fn failed_journal_commit_rolls_back_record_and_media_then_retries() {
    let dir = fixture();
    let root = dir.path().join("app");
    let sources = dir.path().join("sources");
    fs::create_dir(&sources).unwrap();
    let path = sources.join("Generated.png");
    image::RgbaImage::from_pixel(1, 8192, image::Rgba([10, 100, 200, 90]))
        .save(&path)
        .unwrap();
    let before = fs::read(&path).unwrap();
    let s = state(&root);
    let batch = scan(&s, sources.to_str().unwrap(), "blush", None).unwrap();
    let id = entry(&s, &batch);
    s.with_db(|db|db.conn.execute_batch("CREATE TRIGGER fail_import BEFORE UPDATE ON intake_entries WHEN NEW.status='imported' BEGIN SELECT RAISE(ABORT,'generated journal failure'); END;").map_err(db_error)).unwrap();
    assert!(process(&s, &id, false, false).is_err());
    assert_eq!(count(&s), 0);
    assert_eq!(fs::read_dir(root.join("thumbnails")).unwrap().count(), 0);
    let status: String = s
        .with_db(|db| {
            db.conn
                .query_row(
                    "SELECT status FROM intake_entries WHERE id=?1",
                    [&id],
                    |r| r.get(0),
                )
                .map_err(db_error)
        })
        .unwrap();
    assert_eq!(status, "error");
    s.with_db(|db| {
        db.conn
            .execute_batch("DROP TRIGGER fail_import")
            .map_err(db_error)
    })
    .unwrap();
    process(&s, &id, false, false).unwrap();
    assert_eq!(count(&s), 1);
    assert_eq!(fs::read(&path).unwrap(), before);
}
#[test]
fn face_keeps_the_crop_around_the_person() {
    let face = |x: f32, y: f32, width: f32, height: f32| crate::faces::FaceBox {
        x,
        y,
        width,
        height,
    };
    // Each pixel records its own column (wide photo) or row (tall photo), divided by 8.
    let wide = image::DynamicImage::ImageRgb8(image::RgbImage::from_fn(2000, 800, |x, _| {
        image::Rgb([(x / 8) as u8, 0, 0])
    }));
    let tall = image::DynamicImage::ImageRgb8(image::RgbImage::from_fn(620, 3000, |_, y| {
        image::Rgb([(y / 12) as u8, 0, 0])
    }));
    let first = |crop: image::DynamicImage| {
        assert_eq!((crop.width(), crop.height()), (W, H));
        crop.to_rgb8().get_pixel(0, 0).0[0]
    };
    // Without a face the crop stays centred: columns 690 to 1310.
    assert_eq!(first(fill_source(&wide, W, H)), (690 / 8) as u8);
    // A face centred on column 900 is centred in the crop, which starts at column 590.
    assert_eq!(
        first(fill_source_at(&wide, W, H, Some(face(0.4, 0.2, 0.1, 0.25)))),
        (590 / 8) as u8
    );
    // A face near the left edge never pushes the crop outside the photo.
    assert_eq!(
        first(fill_source_at(&wide, W, H, Some(face(0.0, 0.2, 0.05, 0.2)))),
        0
    );
    // In a tall photo the face centre (row 2460) sits 40% down: the crop starts at row 2140.
    assert_eq!(
        first(fill_source_at(&tall, W, H, Some(face(0.4, 0.8, 0.2, 0.04)))),
        (2140 / 12) as u8
    );
    // A face at the bottom edge keeps the crop inside the photo (rows 2200 to 3000).
    assert_eq!(
        first(fill_source_at(
            &tall,
            W,
            H,
            Some(face(0.9, 0.97, 0.05, 0.03))
        )),
        (2200 / 12) as u8
    );
}
