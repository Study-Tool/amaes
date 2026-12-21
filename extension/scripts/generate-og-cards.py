#!/usr/bin/env python3
"""Generates crisp 1200x630 Open Graph social preview PNGs for AMAES Toolkit portal sections."""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
ASSETS_DIR = os.path.join(ROOT, "portal", "assets")
LOGO_PATH = os.path.join(ASSETS_DIR, "amaes-toolkit-logo.png")

FONT_BOLD = "/usr/share/fonts/liberation-sans-fonts/LiberationSans-Bold.ttf"
FONT_REG = "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans.ttf"
FONT_MONO = "/usr/share/fonts/liberation-mono-fonts/LiberationMono-Regular.ttf"

W, H = 1200, 630

CARDS = [
    {
        "file": "og-home.png",
        "kicker": "FREE STUDY ARCHIVE  ·  BROWSER EXTENSION",
        "title": "AMAES Toolkit",
        "subtitle": "Verified quiz answers, searchable course archive, and student discussions for AMAOEd & AMAES Moodle.",
        "pills": ["134 Courses", "11,430+ Verified", "Zero Login", "Chrome & Firefox"],
    },
    {
        "file": "og-courses.png",
        "kicker": "COURSE ARCHIVE  ·  ANSWERS & DISCUSSION",
        "title": "Course Answers & Discussions",
        "subtitle": "Browse verified quiz answers, search questions by keyword, and join per-subject student threads.",
        "pills": ["Verified Answers", "Course Discussions", "1-Click Copy", "Free Access"],
    },
    {
        "file": "og-programs.png",
        "kicker": "COLLEGE TRACKS  ·  SENIOR HIGH SCHOOL",
        "title": "Academic Programs & SHS",
        "subtitle": "Explore subjects grouped by degree track and Grade 11–12 strands including STEM, ABM, HUMSS, GAS, and TVL.",
        "pills": ["BSIT & BSCS", "Engineering & Business", "Grade 11", "Grade 12"],
    },
    {
        "file": "og-forum.png",
        "kicker": "COMMUNITY HUB  ·  FORUM & CONTRIBUTIONS",
        "title": "Forum, Requests & Contribute",
        "subtitle": "Join General, Help & Feedback, and Senior High discussions, upvote missing subjects, or contribute answers.",
        "pills": ["Forum Channels", "Course Requests", "Contribute Answers", "GIF & Image Support"],
    },
    {
        "file": "og-search.png",
        "kicker": "INSTANT FULL-ARCHIVE LOOKUP",
        "title": "Search All Questions",
        "subtitle": "Filter across verified answers, study guides, uncategorized items, and known-wrong options in milliseconds.",
        "pills": ["35,870+ Questions", "Subject & Tier Filters", "Mobile Friendly"],
    },
]


def wrap_text(draw, text, font, max_width):
    words = text.split()
    lines = []
    cur = ""
    for w in words:
        test = (cur + " " + w).strip()
        bbox = draw.textbbox((0, 0), test, font=font)
        if bbox[2] - bbox[0] <= max_width or not cur:
            cur = test
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def render_card(cfg, logo_img):
    img = Image.new("RGB", (W, H), "#0c0d10")
    draw = ImageDraw.Draw(img)

    # Subtle radial-like top-left glow using soft translucent circles
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    for r, alpha in [(420, 14), (300, 18), (190, 22)]:
        od.ellipse((110 - r, 110 - r, 110 + r, 110 + r), fill=(46, 204, 143, alpha))
    img = Image.alpha_composite(img.convert("RGBA"), overlay).convert("RGB")
    draw = ImageDraw.Draw(img)

    # Outer card container
    pad = 44
    draw.rounded_rectangle(
        (pad, pad, W - pad, H - pad),
        radius=26,
        fill="#14161b",
        outline="#292d36",
        width=2,
    )

    # Top-left logo + brand bar
    logo_size = 76
    resized_logo = logo_img.resize((logo_size, logo_size), Image.Resampling.LANCZOS)
    img.paste(resized_logo, (92, 92), resized_logo)

    f_brand = ImageFont.truetype(FONT_BOLD, 30)
    f_kicker = ImageFont.truetype(FONT_BOLD, 18)
    f_title = ImageFont.truetype(FONT_BOLD, 56)
    f_sub = ImageFont.truetype(FONT_REG, 27)
    f_pill = ImageFont.truetype(FONT_BOLD, 20)
    f_footer = ImageFont.truetype(FONT_MONO, 20)

    draw.text((186, 102), "AMAES Toolkit", fill="#f4f4f5", font=f_brand)
    draw.text((186, 142), cfg["kicker"], fill="#34d399", font=f_kicker)

    # Subtle divider
    draw.line((92, 196, W - 92, 196), fill="#262a33", width=2)

    # Main title & subtitle
    draw.text((92, 224), cfg["title"], fill="#ffffff", font=f_title)
    sub_lines = wrap_text(draw, cfg["subtitle"], f_sub, W - 184)
    y = 304
    for line in sub_lines[:3]:
        draw.text((92, y), line, fill="#c4c7ce", font=f_sub)
        y += 38

    # Feature pills
    px = 92
    py = 444
    for pill in cfg["pills"]:
        bb = draw.textbbox((0, 0), pill, font=f_pill)
        tw = bb[2] - bb[0]
        pw = tw + 34
        ph = 42
        draw.rounded_rectangle(
            (px, py, px + pw, py + ph),
            radius=21,
            fill="#1d2129",
            outline="#343946",
            width=2,
        )
        draw.text((px + 17, py + 9), pill, fill="#e4e4e7", font=f_pill)
        px += pw + 14

    # Footer bar
    draw.text((92, H - 96), "study-tool-amaes.pages.dev", fill="#8b909a", font=f_footer)
    right_txt = "Independent Student Study Resource"
    rbb = draw.textbbox((0, 0), right_txt, font=f_footer)
    draw.text((W - 92 - (rbb[2] - rbb[0]), H - 96), right_txt, fill="#6f7582", font=f_footer)

    out_path = os.path.join(ASSETS_DIR, cfg["file"])
    img.save(out_path, format="PNG", optimize=True)
    size_kb = os.path.getsize(out_path) / 1024
    print(f"Generated {cfg['file']} ({W}x{H}, {size_kb:.1f} KB)")


def main():
    logo_img = Image.open(LOGO_PATH).convert("RGBA")
    for cfg in CARDS:
        render_card(cfg, logo_img)


if __name__ == "__main__":
    main()
