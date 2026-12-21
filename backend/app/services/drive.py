"""Personal drive policy. Quotas count original bytes, including items in the bin."""
from fastapi import HTTPException
from sqlalchemy import text

QUOTA = 1_000_000_000
MAX_FILE = 20 * 1024**2
EXTRA = set("sldprt sldasm slddrw prt asm drw ipt iam idw catpart catproduct catdrawing par psm dft fcstd brep brp xmt_txt xmt_bin stpz 3dxml skp rvt rfa dgn eprt easm edrw cgr model cgr vda neu fbx blend 3ds stlbin pdf doc docx xls xlsx ppt pptx odt ods odp rtf txt log csv tsv md json xml yaml yml ini zip rar 7z tar gz bz2 xz tgz tbz tbz2 txz ogv m4v m4a mkv avi mpg mpeg flac ogg opus aac vtk wrl dae off webp heic avif ico psd ai eps nc cnc tap gcode ngc dwt dwf dwfx mp3 mp4 wav mov webm".split())


def check_name(value):
    value = value.strip()
    if not value or value in {".", ".."} or any(ord(c)<32 or c in '/\\:*?"<>|' for c in value):
        raise HTTPException(422, "Geçersiz dosya veya klasör adı.")
    return value


def check_parent(parents, folder, target):
    seen = {folder}
    while target != "default":
        if target in seen:
            raise HTTPException(409, "Klasör kendi içine taşınamaz.")
        seen.add(target)
        target = parents.get(target, "default")


def parents(db, owner):
    if not db.scalar(text("SELECT to_regclass('drive_folders') IS NOT NULL")):
        return {}
    return dict(db.execute(text("SELECT folder, parent FROM drive_folders WHERE owner_id=:owner"),
                           {"owner": owner}).all())


def set_parent(db, owner, folder, parent):
    db.execute(text("""CREATE TABLE IF NOT EXISTS drive_folders (
        owner_id text NOT NULL, folder text NOT NULL, parent text NOT NULL,
        PRIMARY KEY(owner_id, folder))"""))
    db.execute(text("""INSERT INTO drive_folders (owner_id, folder, parent)
        VALUES (:owner, :folder, :parent) ON CONFLICT (owner_id,folder)
        DO UPDATE SET parent=EXCLUDED.parent"""), {"owner":owner, "folder":folder, "parent":parent})


def bin_roots(db, owner):
    if not db.scalar(text("SELECT to_regclass('drive_folder_bin') IS NOT NULL")):
        return set()
    return set(db.scalars(text("SELECT folder FROM drive_folder_bin WHERE owner_id=:owner"),
                          {"owner": owner}))


def set_bin(db, owner, folder, trashed):
    db.execute(text("""CREATE TABLE IF NOT EXISTS drive_folder_bin (
        owner_id text NOT NULL, folder text NOT NULL, PRIMARY KEY(owner_id, folder))"""))
    query = ("INSERT INTO drive_folder_bin VALUES (:owner,:folder) ON CONFLICT DO NOTHING"
             if trashed else "DELETE FROM drive_folder_bin WHERE owner_id=:owner AND folder=:folder")
    db.execute(text(query), {"owner": owner, "folder": folder})


def descendants(links, roots):
    children = {}
    for child, parent in links.items():
        children.setdefault(parent, []).append(child)
    hidden = set(roots)
    pending = list(hidden)
    while pending:
        for child in children.get(pending.pop(), ()):
            if child not in hidden:
                hidden.add(child)
                pending.append(child)
    return hidden


def hidden_folders(db, owner):
    roots = bin_roots(db, owner)
    return descendants(parents(db, owner), roots) if roots else set()


def purge_targets(links, roots, binned_files, requested, empty):
    # Separate bin entries survive when only their former parent is purged.
    available = roots | binned_files
    if not requested or not requested <= available or (empty and requested != available):
        raise HTTPException(409, "Çöp kutusu değişti. Yenileyip tekrar deneyin.")
    selected = roots & requested
    links = {child: parent for child, parent in links.items() if child not in roots}
    return descendants(links, selected), binned_files & requested
