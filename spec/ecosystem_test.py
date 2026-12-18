"""Offline cross-project test. No executable, device, credentials or network needed."""
from pathlib import Path
import json
import os
import shutil
import sys
import tempfile
import zipfile

from jsonschema import Draft202012Validator

SITE = Path(__file__).resolve().parents[1]
for project in ("Devers-Packer", "Devers-Launcher", "Devers-Workmods"):
    sys.path.insert(0, str(SITE.parent / project))


def validate(schema, obj):
    data = json.loads((SITE / "spec" / (schema + ".schema.json")).read_text(encoding="utf-8"))
    Draft202012Validator.check_schema(data)
    Draft202012Validator(data).validate(obj)


def exercise(root):
    os.environ["WORKMODS_CONFIG_DIR"] = str(root / "config")
    from dvp import build
    from devers.archive import extract_package
    from devers.catalog import rows
    from devers.connect_api import ConnectAPI
    from devers.ecosystem import assign_installations, identity, launch_env, public_fields
    from devers.game_lock import acquire
    from workmods.bridge import apply_profile
    from workmods.config import WorkmodsConfig
    from workmods.models import Game
    from workmods.profiles import ModProfileStore

    feed = json.loads((SITE / "data/releases.json").read_text(encoding="utf-8"))
    assert len(rows(feed, "ru")) == 4
    src = root / "source"
    src.mkdir()
    (src / "Demo.exe").write_bytes(b"fixture only")
    package = root / "demo.dvp"
    game = "mbo-demo"
    build(src, package, "Demo", "Demo.exe", game_id=game, game_version="0.1.0", workmods=True)
    with zipfile.ZipFile(package) as archive:
        manifest = json.loads(archive.read("manifest.json"))
        validate("dvp-v2", manifest)
    extract_package(package, root / "temporary")
    assert (root / "temporary" / manifest["exe"]).read_bytes() == b"fixture only"
    meta = identity(manifest)
    config = {}
    assign_installations({"demo.dvp": meta}, config)
    config["workmods_links"] = {meta["installation_id"]: game}
    mods = root / "persistent"
    (mods / "theme").mkdir(parents=True)
    cfg = WorkmodsConfig()
    cfg.add_game(Game(game, "Demo", str(mods)))
    store = ModProfileStore()
    store.create("Demo", game_id=game, enabled=["theme"])
    store.create("Clean", game_id=game, disabled=["theme"])
    apply_profile(cfg, game, store, "Demo")
    with acquire(game):
        env = launch_env(meta, config)
        assert env["DEVERS_MODS_ROOT"] == str(mods.resolve()) and env["DEVERS_GAME_ID"] == game
        try:
            apply_profile(cfg, game, store, "Clean")
        except OSError:
            pass
        else:
            raise AssertionError("Profile changed during a game")
        class Snapshot:
            def games(self):
                return [{"id": "local", "title": "Demo", **public_fields(meta, config)}]
        api = ConnectAPI("test", Snapshot())
        req, poll = api.pairing.request(api.pairing.offer(), "phone")
        assert api.pairing.approve(req)
        _, token = api.pairing.exchange(poll)
        assert api.dispatch("GET", "/api/v1/games")[0] == 401
        code, result = api.dispatch("GET", "/api/v1/games", token=token)
        assert code == 200 and "mods_root" not in json.dumps(result)
        item = result["games"][0]
        validate("connect-game", item)
        assert item["catalog_game_id"] == game
        assert item["mods"] == {"profile": "Demo", "enabled_count": 1}
    shutil.rmtree(root / "temporary")
    assert (mods / "theme").is_dir()
    apply_profile(cfg, game, store, "Clean")
    assert public_fields(meta, config)["mods"]["enabled_count"] == 0
    assert identity({"version": "1.0"}) == {}
    validate("connect-game", {"id": "old", "title": "Legacy"})
    print("PASS: site, DVP writer, extraction, profile lock, Connect API, cleanup, legacy")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        exercise(Path(tmp))
