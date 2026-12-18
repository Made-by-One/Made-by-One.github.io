"""Run real desktop package scanning and profile switching in headless CI."""
from pathlib import Path
import os
import subprocess
import sys
import tempfile

from ecosystem_test import SITE, validate


def run(root):
    os.environ["WORKMODS_CONFIG_DIR"] = str(root / "config")
    os.environ["QT_QPA_PLATFORM"] = "offscreen"
    from PyQt6.QtWidgets import QApplication, QWidget
    from packer import PackWorker
    from devers.games import ManifestScanner
    from devers.ecosystem import assign_installations
    from devers.connect_qt import QtConnectBackend
    from devers.pages.game import GameDetailPage
    from devers.pages.mods import ModsPage
    from workmods.config import WorkmodsConfig
    from workmods.models import Game
    from workmods.profiles import ModProfileStore

    app = QApplication([])
    src = root / "game"
    src.mkdir()
    (src / "Demo.exe").write_bytes(b"fixture only")
    output = root / "demo.dvp"
    worker = PackWorker(str(src), str(output), "Demo", "Demo.exe", None,
                        dict(game_id="mbo-demo", game_version="0.1.0", workmods=True))
    worker.run()
    assert output.exists()
    scanner = ManifestScanner(str(root), {})
    library = {}
    scanner.finished.connect(library.update)
    scanner.run()
    meta = library["demo.dvp"]
    assert meta["game_id"] == "mbo-demo" and meta["workmods"] and meta["exe"] == "Demo.exe"

    desktop = QWidget()
    desktop.manifests, desktop.config, desktop.stats = library, {}, {}
    desktop.active_game_key = None
    assign_installations(library, desktop.config)
    desktop.config["workmods_links"] = {meta["installation_id"]: "mbo-demo"}
    mods = root / "mods"
    (mods / "theme").mkdir(parents=True)
    cfg = WorkmodsConfig()
    cfg.add_game(Game("mbo-demo", "Demo", str(mods)))
    cfg.save()
    store = ModProfileStore(root / "config" / "profiles.json")
    store.create("Clean", game_id="mbo-demo", disabled=["theme"])
    store.create("Demo", game_id="mbo-demo", enabled=["theme"])
    store.save()
    backend = QtConnectBackend(desktop, None)
    dashboard = ModsPage()
    dashboard.render(library, desktop.config)
    assert dashboard.selector.currentData() == "demo.dvp"
    for name, count in (("Clean", 0), ("Demo", 1)):
        subprocess.run([sys.executable, "main.py", "--apply-profile", "mbo-demo", name],
                       cwd=SITE.parent / "Devers-Workmods", check=True, timeout=30)
        dashboard.refresh.click()
        assert dashboard.profile.value.text() == name
        assert dashboard.enabled.value.text() == str(count)
        assert not dashboard.apply.isHidden()
        page = GameDetailPage("demo.dvp", meta, desktop.config, {})
        assert not page.profile_btn.isHidden()
        assert name in page.mods_btn.text()
        game, = backend._games()
        validate("connect-game", game)
        assert game["mods"] == {"profile": name, "enabled_count": count}
        assert "mods_root" not in game and "profiles" not in game
        page.close()
        app.processEvents()
    dashboard.close()
    print("PASS: Packer Qt, Launcher scanner, Workmods subprocess, game page, Connect payload")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        run(Path(tmp))
