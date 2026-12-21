import pytest
from fastapi import HTTPException
from app.services.drive import check_name, check_parent
from app.services.compact_stl import convert, mesh_preview


def test_cycle_and_names():
    check_parent({"child":"parent"}, "child", "default")
    with pytest.raises(HTTPException):
        check_parent({"child":"parent"}, "parent", "child")
    for bad in ["", " ", "..", "../abc", "foo\\bar"]:
        with pytest.raises(HTTPException):
            check_name(bad)
    assert check_name(" Çalışma 1 ") == "Çalışma 1"


@pytest.mark.parametrize("ext,data", [
    ("stl", b"solid a\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendsolid"),
    ("obj", b"v 0 0 0\nv 1 0 0\nv 0 1 0\nf -3 -2 -1"),
])
def test_mesh_files(ext,data):
    assert convert(mesh_preview(data,ext),step_preview=True)["model.glb"].startswith(b"glTF")


def test_folder_bin_keeps_nested_and_independent_deletions():
    from app.services.drive import descendants
    links = {"sub":"parent", "nested":"sub", "other":"default"}
    assert descendants(links, {"parent"}) == {"parent", "sub", "nested"}
    assert descendants(links, {"sub"}) == {"sub", "nested"}
    assert descendants(links, set()) == set()
    assert descendants({"a":"b","b":"a"}, {"a"}) == {"a","b"}


def test_purge_scope_and_snapshot():
    from app.services.drive import purge_targets
    links = {"child":"parent", "other":"child", "nested":"other"}
    roots = {"parent", "other"}
    def purge(ids, empty=False):
        return purge_targets(links, roots, {"file"}, ids, empty)
    assert purge({"parent"}) == ({"parent","child"}, set())
    assert purge({"file"}) == (set(), {"file"})
    assert purge(roots | {"file"}, True) == (roots | {"child","nested"}, {"file"})
    for ids, empty in [({"child"},False), ({"foreign"},False), (roots,True), (set(),True)]:
        with pytest.raises(HTTPException):
            purge(ids,empty)


def test_safe_upload():
    from app.services.scan import safe_upload, EICAR_SIGNATURE
    import io
    import zipfile
    assert not safe_upload("a.exe", b"sample")
    assert not safe_upload("a.jpg", b"MZsample")
    assert not safe_upload("a.txt", EICAR_SIGNATURE)
    for path, data, ok in [("a/b.txt", b"ok", True), ("../a", b"x", False),
                           ("a.exe", b"x", False), ("a/b", EICAR_SIGNATURE, False),
                           ("word/vbaProject.bin", b"x", False)]:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", compression=8) as archive:
            archive.writestr(path, data)
        assert safe_upload("test.zip", buf.getvalue()) == ok
