"""Require matching resource keys in each product for all supported locales."""
from pathlib import Path
import json
from xml.etree import ElementTree

site = Path(__file__).resolve().parents[1]
base = site.parent
languages = ("en", "ru", "uk", "de", "es", "fr", "pt", "zh")
for folder in [site / "localization", base / "Devers-Packer/localization",
               base / "Devers-Launcher/data/localization", base / "Devers-Workmods/data/localization"]:
    for lang in languages:
        keys = set(json.loads((folder / f"{lang}.json").read_bytes()))
        if lang == "en":
            reference = keys
        assert keys == reference, (folder, lang, keys ^ reference)
    print(folder, len(reference))
res = base / "Devers-Connect/app/src/main/res"
for lang in languages:
    folder = "values" if lang == "en" else f"values-{lang}"
    keys = {x.attrib["name"] for x in ElementTree.parse(res / folder / "strings.xml").findall("string")}
    if lang == "en":
        reference = keys
    assert keys == reference, (folder, lang, keys ^ reference)
print("Android", len(reference))
