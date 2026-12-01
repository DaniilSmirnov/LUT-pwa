"""Our own film and Polaroid recipes for the PWA, written in the same
FilmRecipe3D parameters as bionz-x-research mods/film_sims/film_recipes_3d.py.

Nothing here is copied or converted from a third-party LUT or preset pack: every
number was set by hand from public descriptions of how each stock looks (data
sheets, reviews, sample scans), so the tables are ours to ship.

Each entry is (group, recipe, lift, gain). After the recipe, every channel goes
through out = lift + (gain - lift) * out: the black and white of the "print".
That is how the tinted, lifted blacks and creamy whites of instant film are made,
and it also tones the monochrome recipes, which the 3D model keeps neutral.
"""
from film_recipes_3d import FilmRecipe3D as R

NO_LIFT = (0.0, 0.0, 0.0)
NO_GAIN = (1.0, 1.0, 1.0)

FILMS = "Плёнки"
POLA = "Polaroid"

# File ids for names that would not make a clean ASCII id.
IDS = {"Polaroid Просроченный": "polaroid-expired"}

EXTRA = [
    # ---- Kodak ----
    (FILMS, R(name="Portra 800", shadow_toe=0.0, mid_contrast=1.04, crossover=0.27, highlight_rolloff=0.48,
              shoulder=0.45, black_fade=0.008, white_ceiling=0.992, saturation=1.0, warmth=0.040,
              red_amber=0.10, green_olive=0.10, blue_cyan=0.08, highlight_desat=0.26, sky_luma=-0.04,
              sky_sat=-0.05, foliage_sat=-0.06, red_highlight_hue=0.06, skin_protect=0.90,
              shadow_warmth=0.005, highlight_warmth=0.030), NO_LIFT, NO_GAIN),
    (FILMS, R(name="Ultramax 400", shadow_toe=-0.08, mid_contrast=1.12, crossover=0.27, highlight_rolloff=0.38,
              shoulder=0.35, black_fade=0.005, white_ceiling=0.995, saturation=1.12, warmth=0.040,
              red_amber=0.10, green_olive=0.08, blue_cyan=0.06, highlight_desat=0.18, sky_luma=-0.05,
              foliage_luma=0.02, foliage_sat=0.05, red_luma=0.02, red_highlight_hue=0.08, skin_protect=0.85,
              shadow_warmth=-0.010, shadow_tint=-0.012, highlight_warmth=0.035), NO_LIFT, NO_GAIN),
    (FILMS, R(name="ColorPlus 200", shadow_toe=0.0, mid_contrast=1.05, crossover=0.28, highlight_rolloff=0.42,
              shoulder=0.40, black_fade=0.012, white_ceiling=0.985, saturation=1.02, warmth=0.055,
              red_amber=0.12, green_olive=0.14, blue_cyan=0.05, highlight_desat=0.22, sky_sat=-0.08,
              foliage_sat=-0.03, red_highlight_hue=0.10, skin_protect=0.85, shadow_warmth=0.010,
              highlight_warmth=0.040, highlight_tint=-0.008), NO_LIFT, NO_GAIN),
    (FILMS, R(name="Ektachrome E100", shadow_toe=-0.16, mid_contrast=1.22, crossover=0.28, highlight_rolloff=0.32,
              shoulder=0.25, white_ceiling=1.0, saturation=1.12, warmth=-0.020, red_amber=-0.02,
              green_olive=-0.02, blue_cyan=-0.04, highlight_desat=0.14, sky_luma=-0.10, sky_sat=0.12,
              foliage_sat=0.04, skin_protect=0.85, shadow_warmth=-0.020, highlight_warmth=-0.005), NO_LIFT, NO_GAIN),
    (FILMS, R(name="Kodachrome 64", shadow_toe=-0.20, mid_contrast=1.25, crossover=0.28, highlight_rolloff=0.36,
              shoulder=0.30, black_fade=0.004, white_ceiling=0.985, saturation=1.10, warmth=0.025,
              red_amber=-0.04, green_olive=0.12, blue_cyan=0.10, highlight_desat=0.22, sky_luma=-0.14,
              sky_sat=0.04, foliage_luma=-0.06, red_luma=-0.04, red_highlight_hue=0.06, skin_protect=0.85,
              shadow_warmth=0.015, highlight_warmth=0.020), NO_LIFT, NO_GAIN),
    (FILMS, R(name="Tri-X 400", shadow_toe=-0.12, mid_contrast=1.22, crossover=0.28, highlight_rolloff=0.40,
              shoulder=0.35, black_fade=0.006, white_ceiling=0.990, sky_luma=-0.04, red_luma=0.02,
              monochrome=True, bw_weights=(0.30, 0.56, 0.14)), NO_LIFT, NO_GAIN),
    # ---- Fuji ----
    (FILMS, R(name="Superia 400", shadow_toe=-0.08, mid_contrast=1.12, crossover=0.27, highlight_rolloff=0.40,
              shoulder=0.35, black_fade=0.006, white_ceiling=0.992, saturation=1.08, warmth=-0.010,
              red_amber=0.04, green_olive=-0.06, blue_cyan=0.10, highlight_desat=0.20, sky_sat=0.02,
              foliage_sat=0.08, skin_protect=0.85, shadow_warmth=-0.020, shadow_tint=-0.025,
              highlight_warmth=0.015, highlight_tint=0.008), NO_LIFT, NO_GAIN),
    (FILMS, R(name="Fujicolor C200", shadow_toe=0.04, mid_contrast=1.0, crossover=0.27, highlight_rolloff=0.45,
              shoulder=0.40, black_fade=0.010, white_ceiling=0.990, saturation=0.96, warmth=-0.020,
              green_olive=-0.04, blue_cyan=0.12, highlight_desat=0.28, sky_sat=-0.04, foliage_sat=0.02,
              skin_protect=0.88, shadow_warmth=-0.015, shadow_tint=-0.020, highlight_warmth=0.010), NO_LIFT, NO_GAIN),
    (FILMS, R(name="Provia 100F", shadow_toe=-0.12, mid_contrast=1.16, crossover=0.28, highlight_rolloff=0.34,
              shoulder=0.30, saturation=1.06, blue_cyan=0.02, highlight_desat=0.16, sky_luma=-0.06,
              sky_sat=0.06, skin_protect=0.90), NO_LIFT, NO_GAIN),
    # ---- Cine / Ilford ----
    (FILMS, R(name="CineStill 50D", shadow_toe=0.04, mid_contrast=1.0, crossover=0.28, highlight_rolloff=0.55,
              shoulder=0.50, black_fade=0.008, white_ceiling=0.990, saturation=0.98, warmth=-0.015,
              red_amber=0.08, green_olive=0.06, blue_cyan=0.14, highlight_desat=0.28, sky_sat=0.04,
              foliage_sat=-0.06, skin_protect=0.90, shadow_warmth=-0.025, highlight_warmth=0.020), NO_LIFT, NO_GAIN),
    (FILMS, R(name="Delta 3200", shadow_toe=0.05, mid_contrast=1.10, crossover=0.30, highlight_rolloff=0.50,
              shoulder=0.40, black_fade=0.020, white_ceiling=0.975, monochrome=True,
              bw_weights=(0.33, 0.55, 0.12)), NO_LIFT, NO_GAIN),
    # ---- Polaroid ----
    (POLA, R(name="Polaroid 600", shadow_toe=0.10, mid_contrast=0.92, crossover=0.30, highlight_rolloff=0.60,
             shoulder=0.55, black_fade=0.010, white_ceiling=0.975, saturation=0.82, warmth=0.030,
             red_amber=0.10, green_olive=-0.10, blue_cyan=0.18, highlight_desat=0.38, sky_sat=-0.10,
             foliage_sat=-0.12, skin_protect=0.75, shadow_warmth=-0.040, shadow_tint=-0.010,
             highlight_warmth=0.035, highlight_tint=-0.005),
     (0.030, 0.045, 0.062), (0.990, 0.975, 0.930)),
    (POLA, R(name="Polaroid SX-70", shadow_toe=0.18, mid_contrast=0.82, crossover=0.30, highlight_rolloff=0.70,
             shoulder=0.60, black_fade=0.010, white_ceiling=0.975, saturation=0.70, warmth=0.060,
             red_amber=0.14, green_olive=0.16, blue_cyan=0.12, highlight_desat=0.42, skin_protect=0.85,
             shadow_warmth=0.020, highlight_warmth=0.050),
     (0.060, 0.042, 0.030), (0.990, 0.960, 0.890)),
    (POLA, R(name="Polaroid i-Type", shadow_toe=0.02, mid_contrast=1.02, crossover=0.29, highlight_rolloff=0.50,
             shoulder=0.45, black_fade=0.006, white_ceiling=0.985, saturation=0.90, warmth=0.025,
             red_amber=0.08, green_olive=-0.06, blue_cyan=0.14, highlight_desat=0.30, foliage_sat=-0.06,
             skin_protect=0.82, shadow_warmth=-0.030, highlight_warmth=0.030),
     (0.016, 0.024, 0.036), (0.995, 0.985, 0.945)),
    (POLA, R(name="Polaroid 600 B&W", shadow_toe=0.10, mid_contrast=1.0, crossover=0.30, highlight_rolloff=0.55,
             shoulder=0.50, black_fade=0.010, white_ceiling=0.975, monochrome=True,
             bw_weights=(0.32, 0.56, 0.12)),
     (0.045, 0.042, 0.038), (0.975, 0.955, 0.915)),
    (POLA, R(name="Polaroid Просроченный", shadow_toe=0.15, mid_contrast=0.85, crossover=0.30, highlight_rolloff=0.65,
             shoulder=0.55, black_fade=0.010, white_ceiling=0.970, saturation=0.62, warmth=-0.020,
             green_olive=-0.12, blue_cyan=0.20, highlight_desat=0.45, foliage_sat=-0.15, skin_protect=0.60,
             shadow_warmth=-0.050, shadow_tint=0.030, highlight_warmth=0.060, highlight_tint=-0.020),
     (0.075, 0.045, 0.085), (0.970, 0.940, 0.800)),
]
