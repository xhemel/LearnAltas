"""Canonical, bounded v1 containers. Extraction never delegates to extractall."""

import stat
import zlib
from dataclasses import dataclass
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZIP_STORED, BadZipFile, ZipFile, ZipInfo

from . import PACKAGE_VERSION
from .common import Invalid, as_file, atomic, check, digest, identity, loads, mime, relative, validate

MAX_ARCHIVE = 64 * 1024**2
MAX_EXPANDED = 96 * 1024**2
MAX_MEMBER = 24 * 1024**2
MAX_FILES = 1024
MANIFEST = "manifest.json"
FORMATS = {"lesson", "term"}


def inventory(files):
    return {
        key: {"sha256": digest(raw), "bytes": len(raw), "mediaType": mime(key)}
        for key, raw in files.items()
        if key != MANIFEST
    }


def paths(names):
    check(1 <= len(names) <= MAX_FILES, "Unexpected number of package members")
    seen = {}
    for name in names:
        folded = relative(name).casefold()
        check(folded not in seen, f"Duplicate member {name}")
        seen[folded] = name
    for name in seen:
        parts = name.split("/")
        for i in range(1, len(parts)):
            check("/".join(parts[:i]) not in seen, f"File/directory collision {name}")
    check(MANIFEST in names, "Missing manifest.json")


def zip_bytes(files):
    paths(list(files))
    stream = BytesIO()
    with ZipFile(stream, "w", allowZip64=False) as archive:
        for name in sorted(files, key=lambda n: (n != MANIFEST, n)):
            info = ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            info.create_system = 3
            info.external_attr = (stat.S_IFREG | 0o644) << 16
            archive.writestr(info, files[name], compress_type=ZIP_DEFLATED, compresslevel=9)
    check(stream.tell() <= MAX_ARCHIVE, "Package exceeds compressed limit")
    return stream.getvalue()


def unzip(raw):
    check(len(raw) <= MAX_ARCHIVE and raw.startswith(b"PK\x03\x04"), "Invalid or oversized ZIP")
    try:
        with ZipFile(BytesIO(raw)) as archive:
            entries = archive.infolist()
            paths([e.orig_filename for e in entries])
            check(sum(e.file_size for e in entries) <= MAX_EXPANDED, "Expanded limit exceeded")
            result = {}
            for e in entries:
                mode = e.external_attr >> 16
                check(
                    e.orig_filename == e.filename
                    and not e.is_dir()
                    and e.file_size <= MAX_MEMBER
                    and e.compress_type in (ZIP_DEFLATED, ZIP_STORED)
                    and not e.flag_bits & 1
                    and stat.S_IFMT(mode) in (0, stat.S_IFREG),
                    f"Unsupported ZIP member {e.orig_filename!r}",
                )
                with archive.open(e) as f:
                    value = f.read(MAX_MEMBER + 1)
                check(len(value) == e.file_size, f"Truncated {e.filename}")
                result[e.filename] = value
            return result
    except (RuntimeError, BadZipFile, EOFError, zlib.error) as exc:
        raise Invalid(f"Bad package — {exc}") from exc


def workspace(directory):
    check(directory.is_dir() and not directory.is_symlink(), f"Missing workspace {directory}")
    files = {}
    size = 0
    for p in directory.rglob("*"):
        check(not p.is_symlink(), f"Symlink in package {p}")
        if p.is_dir() or p.name in (".DS_Store", "Thumbs.db"):
            continue
        check(p.is_file() and p.stat().st_size <= MAX_MEMBER, f"Unexpected file {p}")
        size += p.stat().st_size
        check(size <= MAX_EXPANDED and len(files) < MAX_FILES, "Package limits exceeded")
        files[relative(p.relative_to(directory).as_posix())] = p.read_bytes()
    return files


def upgrade(manifest, files):
    """Normalize an early authoring manifest without modifying its source archive."""
    version = manifest.get("version")
    check(
        type(version) is int and 0 <= version <= PACKAGE_VERSION,
        f"Unsupported package version {version!r}. Reader supports v{PACKAGE_VERSION}",
    )
    # v0 is the draft interchange profile. It used locales and an implicit first revision.
    # New format migrations must be sequential, deterministic and preserve the content ID.
    if version == 0:
        manifest = dict(manifest)
        check("languages" not in manifest and "locales" in manifest, "Malformed v0 locales")
        manifest["languages"] = manifest.pop("locales")
        manifest.setdefault("revision", 1)
        manifest["version"] = 1
    check(manifest["version"] == PACKAGE_VERSION, "Incomplete format upgrade")
    return manifest, files


@dataclass
class Package:
    manifest: dict
    files: dict
    source: str = ""

    @property
    def id(self):
        return self.manifest["id"]

    @property
    def kind(self):
        return self.manifest["format"]

    def text(self, path):
        check(path in self.files, f"{self.id} is missing {path}")
        return self.files[path].decode("utf-8")

    def json(self, path):
        return loads(self.text(path), f"{self.id}/{path}")

    def canonical(self):
        return zip_bytes(self.files)

    def write(self, path):
        check(path.suffix == "." + self.kind, f"Use .{self.kind} for {self.id}")
        atomic(path, self.canonical())

    def extract(self, directory):
        check(
            not directory.exists() and not directory.is_symlink(),
            f"Choose a new, empty workspace path instead of {directory}",
        )
        directory.mkdir(parents=True)
        for name, value in self.files.items():
            p = directory / relative(name)
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(value)

    @classmethod
    def make(cls, files, source="", verify=False):
        files = dict(files)
        paths(list(files))
        original = loads(files[MANIFEST], f"{source}/manifest.json")
        check(
            isinstance(original, dict)
            and isinstance(original.get("format"), str)
            and original.get("format") in FORMATS,
            "Unknown package format",
        )
        if verify:
            check(original.get("files") == inventory(files), f"{source} has a broken resource inventory")
        m, files = upgrade(original, files)
        if verify:
            validate(m["format"], m, source)
        m["files"] = inventory(files)
        files[MANIFEST] = as_file(m)
        if not verify:
            validate(m["format"], m, source)
        identity(m["id"])
        check(
            max(map(len, files.values())) <= MAX_MEMBER and sum(map(len, files.values())) <= MAX_EXPANDED,
            "Package limits exceeded",
        )
        for name in files:
            if name.endswith(".json"):
                loads(files[name], f"{m['id']}/{name}")
            elif mime(name).startswith("text/"):
                files[name].decode("utf-8")
        return cls(m, files, source)

    @classmethod
    def load(cls, path, deterministic=False):
        path = Path(path)
        if path.is_dir():
            return cls.make(workspace(path), str(path))
        check(
            path.is_file() and not path.is_symlink() and path.stat().st_size <= MAX_ARCHIVE,
            f"Missing, unsafe or oversized input {path}",
        )
        raw = path.read_bytes()
        package = cls.make(unzip(raw), str(path), verify=True)
        check(path.suffix == "." + package.kind, f"Incorrect extension for {path}")
        if deterministic:
            check(raw == package.canonical(), f"Noncanonical ZIP {path}. Unpack and repack first")
        return package
