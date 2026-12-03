"""Looks inspired by the colour grading of video games, films and TV series.

Same rules as extra_looks.py: nothing here is copied or converted from a
third-party LUT, preset pack or game file. A colour grade is a set of choices
(teal shadows, amber haze, crushed blacks, a green cast), and every number below
was set by hand from how the game or film looks on screen, in the same
FilmRecipe3D parameters as the film stocks. The tables are ours to ship.

Each entry is (group, recipe, lift, gain), as in extra_looks.py. The preset name
says what the look is inspired by; the app shows nothing from the work itself.
"""
from film_recipes_3d import FilmRecipe3D as R

NO_LIFT = (0.0, 0.0, 0.0)
NO_GAIN = (1.0, 1.0, 1.0)

GAMES = "Игры"
SCREEN = "Кино и сериалы"

# File ids: the names are Cyrillic or carry punctuation.
IDS = {
    "Пустошь": "game-wasteland",
    "Заражённый город": "game-infected-city",
    "Найт-Сити": "game-night-city",
    "Дикий Запад": "game-wild-west",
    "Туманный город": "game-foggy-town",
    "Неон Вайс-Сити": "game-vice-neon",
    "Зона": "game-zone",
    "Курьер": "game-courier",
    "Паркур": "game-parkour",
    "Леонида": "game-leonida",
    "Ведьмак": "game-witcher",
    "Во все тяжкие": "screen-breaking-bad",
    "Очень странные дела": "screen-stranger-things",
    "Чернобыль": "screen-chernobyl",
    "Нуар": "screen-noir",
}

SCREEN_LOOKS = [
    # ---- Games ----
    # Fallout: New Vegas — sun-bleached amber haze over everything, faded blacks.
    (GAMES, R(name="Пустошь", shadow_toe=0.06, mid_contrast=1.05, crossover=0.30, highlight_rolloff=0.50,
              shoulder=0.45, black_fade=0.020, white_ceiling=0.970, saturation=0.62, warmth=0.12,
              red_amber=0.18, green_olive=0.25, blue_cyan=0.10, highlight_desat=0.40, sky_sat=-0.35,
              foliage_sat=-0.30, skin_protect=0.40, shadow_warmth=0.030, highlight_warmth=0.060),
     (0.035, 0.022, 0.0), (1.0, 0.955, 0.80)),
    # The Last of Us — overgrown and grim: desaturated, green-teal shadows, warm skin kept.
    (GAMES, R(name="Заражённый город", shadow_toe=-0.06, mid_contrast=1.12, crossover=0.28, highlight_rolloff=0.45,
              shoulder=0.40, black_fade=0.010, white_ceiling=0.980, saturation=0.72, warmth=0.010,
              red_amber=0.10, green_olive=0.18, blue_cyan=0.12, highlight_desat=0.30, sky_sat=-0.30,
              foliage_sat=-0.05, skin_protect=0.85, shadow_warmth=-0.035, shadow_tint=-0.040,
              highlight_warmth=0.030, highlight_tint=-0.010),
     (0.0, 0.014, 0.010), (1.0, 0.99, 0.95)),
    # Cyberpunk 2077 — acid-yellow highlights over teal and magenta shadows, punchy.
    (GAMES, R(name="Найт-Сити", shadow_toe=-0.14, mid_contrast=1.25, crossover=0.28, highlight_rolloff=0.35,
              shoulder=0.30, black_fade=0.0, white_ceiling=1.0, saturation=1.30, warmth=0.040,
              red_amber=-0.08, green_olive=0.10, blue_cyan=0.18, highlight_desat=0.10, sky_sat=0.15,
              skin_protect=0.55, shadow_warmth=-0.050, shadow_tint=0.035, highlight_warmth=0.060,
              highlight_tint=-0.050),
     (0.0, 0.018, 0.035), (1.0, 0.985, 0.78)),
    # Red Dead Redemption 2 — golden-hour prairie: warm, soft, painterly, lifted shadows.
    (GAMES, R(name="Дикий Запад", shadow_toe=0.04, mid_contrast=1.06, crossover=0.29, highlight_rolloff=0.55,
              shoulder=0.50, black_fade=0.014, white_ceiling=0.975, saturation=0.90, warmth=0.090,
              red_amber=0.14, green_olive=0.22, blue_cyan=0.08, highlight_desat=0.32, sky_luma=-0.05,
              sky_sat=-0.12, foliage_sat=-0.10, red_highlight_hue=0.10, skin_protect=0.80,
              shadow_warmth=0.010, shadow_tint=-0.010, highlight_warmth=0.055), NO_LIFT, NO_GAIN),
    # Silent Hill — fog: milky, low contrast, colour almost gone, a cold green-grey cast.
    (GAMES, R(name="Туманный город", shadow_toe=0.22, mid_contrast=0.82, crossover=0.32, highlight_rolloff=0.55,
              shoulder=0.50, black_fade=0.045, white_ceiling=0.950, saturation=0.42, warmth=-0.030,
              green_olive=0.10, blue_cyan=0.06, highlight_desat=0.50, skin_protect=0.30,
              shadow_warmth=-0.020, shadow_tint=-0.020, highlight_tint=-0.008),
     (0.040, 0.045, 0.045), (0.96, 0.97, 0.95)),
    # GTA: Vice City — 80s Miami: hot pink and turquoise, saturated, bright.
    (GAMES, R(name="Неон Вайс-Сити", shadow_toe=-0.04, mid_contrast=1.10, crossover=0.27, highlight_rolloff=0.40,
              shoulder=0.35, black_fade=0.010, white_ceiling=0.990, saturation=1.28, warmth=-0.020,
              red_amber=-0.12, green_olive=-0.14, blue_cyan=0.25, highlight_desat=0.15, sky_luma=0.04,
              sky_sat=0.20, foliage_sat=0.05, skin_protect=0.60, shadow_warmth=-0.030,
              shadow_tint=0.050, highlight_warmth=0.015, highlight_tint=0.045),
     (0.035, 0.0, 0.050), (1.0, 0.93, 0.98)),
    # S.T.A.L.K.E.R. / Metro — the Zone: olive-brown, drained, heavy and overcast.
    (GAMES, R(name="Зона", shadow_toe=-0.04, mid_contrast=1.10, crossover=0.29, highlight_rolloff=0.45,
              shoulder=0.40, black_fade=0.015, white_ceiling=0.970, saturation=0.55, warmth=0.040,
              red_amber=0.16, green_olive=0.30, blue_cyan=0.06, highlight_desat=0.38, sky_luma=0.04,
              sky_sat=-0.45, foliage_sat=-0.15, skin_protect=0.50, shadow_warmth=0.010,
              shadow_tint=-0.045, highlight_warmth=0.030, highlight_tint=-0.025),
     (0.012, 0.016, 0.0), (0.95, 0.97, 0.84)),
    # Death Stranding — cold, wet, grey-blue landscapes with muted earth.
    (GAMES, R(name="Курьер", shadow_toe=0.02, mid_contrast=1.06, crossover=0.29, highlight_rolloff=0.50,
              shoulder=0.45, black_fade=0.012, white_ceiling=0.980, saturation=0.68, warmth=-0.060,
              red_amber=0.06, green_olive=0.12, blue_cyan=0.14, highlight_desat=0.30, sky_sat=-0.10,
              foliage_sat=-0.20, skin_protect=0.75, shadow_warmth=-0.045, shadow_tint=-0.010,
              highlight_warmth=-0.015),
     (0.0, 0.006, 0.016), (0.92, 0.965, 1.0)),
    # Mirror's Edge — clinical high-key white city with clean, bold primaries.
    (GAMES, R(name="Паркур", shadow_toe=-0.08, mid_contrast=1.15, crossover=0.26, highlight_rolloff=0.25,
              shoulder=0.20, black_fade=0.0, white_ceiling=1.0, saturation=1.18, warmth=-0.030,
              red_amber=-0.06, blue_cyan=0.04, highlight_desat=0.45, sky_luma=0.02, sky_sat=0.12,
              foliage_sat=0.10, skin_protect=0.85, shadow_warmth=-0.020, highlight_warmth=-0.010),
     (0.0, 0.0, 0.006), (1.0, 1.0, 1.0)),

    # GTA VI — Leonida / Vice City today: hot sun, saturated sunset orange and pink,
    # turquoise water and sky, glossy contrast.
    (GAMES, R(name="Леонида", shadow_toe=-0.10, mid_contrast=1.18, crossover=0.27, highlight_rolloff=0.40,
              shoulder=0.38, black_fade=0.0, white_ceiling=0.995, saturation=1.35, warmth=0.100,
              red_amber=0.06, green_olive=-0.04, blue_cyan=0.22, highlight_desat=0.12, sky_luma=-0.04,
              sky_sat=0.20, foliage_sat=0.10, red_highlight_hue=0.10, skin_protect=0.80,
              shadow_warmth=-0.040, shadow_tint=0.030, highlight_warmth=0.070, highlight_tint=0.045),
     (0.0, 0.020, 0.035), (1.0, 0.95, 0.90)),
    # The Witcher 3 — painterly fantasy: deep rich greens, golden sunlight, cool blue shadows.
    (GAMES, R(name="Ведьмак", shadow_toe=-0.06, mid_contrast=1.12, crossover=0.28, highlight_rolloff=0.45,
              shoulder=0.40, black_fade=0.008, white_ceiling=0.985, saturation=1.22, warmth=0.070,
              red_amber=0.08, green_olive=0.12, blue_cyan=0.06, highlight_desat=0.20, sky_luma=-0.06,
              sky_sat=0.05, foliage_luma=-0.03, foliage_sat=0.22, red_highlight_hue=0.06, skin_protect=0.85,
              shadow_warmth=-0.060, shadow_tint=-0.010, highlight_warmth=0.080, highlight_tint=-0.010),
     (0.0, 0.010, 0.030), (1.0, 0.96, 0.84)),

    # ---- Films and series ----
    # Breaking Bad — the New Mexico desert scenes: tobacco-yellow, hot and contrasty.
    (SCREEN, R(name="Во все тяжкие", shadow_toe=-0.08, mid_contrast=1.16, crossover=0.28, highlight_rolloff=0.40,
               shoulder=0.35, black_fade=0.006, white_ceiling=0.985, saturation=1.05, warmth=0.10,
               red_amber=0.18, green_olive=0.28, blue_cyan=0.06, highlight_desat=0.20, sky_sat=-0.15,
               foliage_sat=-0.10, skin_protect=0.45, shadow_warmth=0.020, shadow_tint=-0.020,
               highlight_warmth=0.060, highlight_tint=-0.030),
     (0.010, 0.008, 0.0), (1.0, 0.97, 0.78)),
    # Stranger Things — 80s Kodak memory: warm skin, teal night shadows, a little fade.
    (SCREEN, R(name="Очень странные дела", shadow_toe=0.02, mid_contrast=1.10, crossover=0.28, highlight_rolloff=0.45,
               shoulder=0.40, black_fade=0.014, white_ceiling=0.980, saturation=1.02, warmth=0.050,
               red_amber=0.08, green_olive=0.10, blue_cyan=0.14, highlight_desat=0.22, sky_sat=-0.05,
               foliage_sat=-0.05, red_highlight_hue=0.08, skin_protect=0.85, shadow_warmth=-0.050,
               shadow_tint=-0.015, highlight_warmth=0.040),
     (0.0, 0.012, 0.020), (1.0, 0.99, 0.95)),
    # Chernobyl (HBO) — Soviet grey-green, drained, overcast, cold skin.
    (SCREEN, R(name="Чернобыль", shadow_toe=0.0, mid_contrast=1.08, crossover=0.29, highlight_rolloff=0.50,
               shoulder=0.45, black_fade=0.014, white_ceiling=0.970, saturation=0.50, warmth=-0.020,
               red_amber=0.10, green_olive=0.20, blue_cyan=0.10, highlight_desat=0.40, sky_sat=-0.40,
               foliage_sat=-0.20, skin_protect=0.35, shadow_warmth=-0.020, shadow_tint=-0.050,
               highlight_warmth=0.010, highlight_tint=-0.030), NO_LIFT, NO_GAIN),
    # Sin City / film noir — hard black and white, red filter, deep blacks.
    (SCREEN, R(name="Нуар", shadow_toe=-0.30, mid_contrast=1.45, crossover=0.30, highlight_rolloff=0.30,
               shoulder=0.25, black_fade=0.0, white_ceiling=1.0, sky_luma=-0.12, red_luma=0.06,
               monochrome=True, bw_weights=(0.50, 0.42, 0.08)), NO_LIFT, NO_GAIN),
]
