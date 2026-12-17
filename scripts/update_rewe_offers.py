#!/usr/bin/env python3
"""Refresh the store-specific REWE Norf offer snapshot from REWE's public market page."""
import json, re, sys
from datetime import datetime, timezone
from pathlib import Path
import requests
from bs4 import BeautifulSoup

URL = "https://www.rewe.de/angebote/neuss-norf/1469463/rewe-lessingplatz-4/"
OUT = Path("data/rewe-offers.json")
HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; AdamHubOffers/1.0; +https://github.com/klob1n/adams-rubber-empire)"}
CATEGORY_RULES = [
    ("drinks", ["getränk", "wasser", "cola", "energy", "saft", "limonade"]),
    ("snacks", ["schokolade", "riegel", "chips", "süß", "salzig", "keks", "bonbon", "nuss"]),
    ("fresh", ["obst", "gemüse", "salat", "apfel", "birne", "tomate"]),
    ("chilled", ["kühl", "joghurt", "käse", "milch", "wurst", "aufschnitt", "fleisch"]),
    ("frozen", ["tiefkühl", "gefroren", "pizza", "eis"]),
    ("pantry", ["pesto", "nudel", "pasta", "eintopf", "mehl", "öl", "konserve", "reis"]),
    ("beer", ["bier", "pils", "alkoholfrei"]),
    ("drugstore", ["drogerie", "shampoo", "waschmittel", "zahnpasta", "pflege"]),
    ("household", ["haushalt", "reiniger", "papier", "küche"]),
]
LABELS = {"drinks":"Alkoholfreie Getränke","snacks":"Süßes & Salziges","fresh":"Obst & Gemüse","chilled":"Kühlung","frozen":"Tiefkühl","pantry":"Vorrat & Kochen","beer":"Bier","drugstore":"Drogerie","household":"Haushalt","other":"Weitere Angebote"}

def category_for(name, section=""):
    text = (name + " " + section).lower()
    for category, words in CATEGORY_RULES:
        if any(word in text for word in words):
            return category
    return "other"

def euro_values(text):
    text = re.sub(r"niedrigster preis[^\n]*", "", text, flags=re.I)
    return re.findall(r"\d+[,.]\d{2}\s*€", text)

def main():
    response = requests.get(URL, headers=HEADERS, timeout=45)
    response.raise_for_status()
    soup = BeautifulSoup(response.text, "html.parser")
    offers, seen = [], set()
    for heading in soup.find_all(["h3", "h4"]):
        name = " ".join(heading.get_text(" ", strip=True).split())
        if not name or len(name) > 100 or name.lower() in seen:
            continue
        node = heading
        chosen = None
        for _ in range(8):
            if node is None:
                break
            text = " ".join(node.get_text(" ", strip=True).split())
            values = euro_values(text)
            if values and len(text) < 1600:
                chosen = node
                break
            node = node.parent
        if chosen is None:
            continue
        card_text = " ".join(chosen.get_text(" ", strip=True).split())
        values = euro_values(card_text)
        if not values:
            continue
        old = chosen.find(["del", "s"])
        old_price = " ".join(old.get_text(" ", strip=True).split()) if old else None
        price = values[-1]
        if old_price and old_price == price:
            old_price = None
        # The nearest preceding section heading gives a useful department label.
        section = ""
        for previous in heading.find_all_previous(["h2", "h3"]):
            if previous.name == "h2":
                section = previous.get_text(" ", strip=True)
                break
        description = card_text.replace(name, "", 1)
        if old_price:
            description = description.replace(old_price, "")
        description = re.sub(r"\d+[,.]\d{2}\s*€", "", description)
        description = re.sub(r"niedrigster preis[^.]*", "", description, flags=re.I)
        description = " ".join(description.split()).strip(" ·|,-")
        image = chosen.find("img")
        image_url = None
        if image:
            image_url = image.get("src") or image.get("data-src")
            if image_url and image_url.startswith("//"):
                image_url = "https:" + image_url
        category = category_for(name, section)
        offers.append({
            "name": name, "description": description[:180], "price": price,
            "oldPrice": old_price, "category": category,
            "categoryLabel": LABELS[category], "unit": "",
            "image": image_url
        })
        seen.add(name.lower())

    # Avoid replacing a known-good snapshot with an incomplete or blocked page.
    if len(offers) < 10:
        raise RuntimeError(f"Only {len(offers)} offer cards could be extracted; refusing to publish an incomplete snapshot.")
    validity = ""
    page_text = soup.get_text(" ", strip=True)
    match = re.search(r"(?:Diese Woche|Gültig)[^0-9]{0,40}(\d{1,2}\.\d{1,2}\.\s*bis\s*\d{1,2}\.\d{1,2}\.\d{4})", page_text)
    if match:
        validity = match.group(1)
    data = {
        "store": "REWE Norf · Lessingplatz 4, 41469 Neuss",
        "source": URL,
        "updatedAt": datetime.now(timezone.utc).astimezone().strftime("%d.%m.%Y %H:%M"),
        "validity": validity,
        "offers": offers
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Published {len(offers)} offer cards from the official REWE Norf page.")

if __name__ == "__main__":
    main()
