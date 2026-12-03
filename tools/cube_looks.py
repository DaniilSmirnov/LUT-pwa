"""Third-party .cube LUTs that the PWA ships, each with an explicit licence that
allows redistribution. gen_looks.py downloads them and bakes them into the same
33^3 uint16 tables as our own recipes.

Only add a LUT here when its source states a licence that lets us redistribute
the file (CC0, CC BY, MIT ...). Record the author, licence and page.

Editor Hub "Movie looks": https://editor-hub.com/assets/luts
  «EditorHub Originals, Movie looks and Surprise LUTs are made by us and released
  as CC0 — use them anywhere, no strings.» Every file also says so in its header.
  Film titles name the film each look is inspired by; the LUTs are Editor Hub's
  own, not taken from the films.

A few of them barely change a daylight photo, so we grade on top of them
(CC0 allows it): TWEAKS runs the .cube output through one of our FilmRecipe3D
recipes and a lift/gain, the same tools as screen_looks.py.
"""
from film_recipes_3d import FilmRecipe3D as R

EDITOR_HUB = {
    "author": "Editor Hub",
    "license": "CC0 1.0",
    "page": "https://editor-hub.com/assets/luts",
    "base": "https://editor-hub.com/luts/",
}

SCREEN = "Кино и сериалы"

# (file id on Editor Hub, our name, group, source). Our id is the file id.
CUBE_LOOKS = [(slug, name, SCREEN, EDITOR_HUB) for slug, name in [
    ("eh-movie-code-green", "Матрица"),
    ("eh-movie-wasteland", "Безумный Макс"),
    ("eh-movie-amber-haze", "Бегущий 2049"),
    ("eh-movie-montmartre", "Амели"),
    ("eh-movie-pastel-hotel", "Гранд Будапешт"),
    ("eh-movie-stairway", "Джокер"),
    ("eh-movie-arrakis", "Дюна"),
    ("eh-movie-red-accent", "Город грехов"),
    ("eh-movie-miami-blue", "Лунный свет"),
    ("eh-movie-night-drive", "Драйв"),
    ("eh-movie-bleach-bypass", "Рядовой Райан"),
    ("eh-movie-dust-bowl", "О где же ты, брат"),
    ("eh-movie-coral-soft", "Она"),
    ("eh-movie-crimson-hallway", "Любовное настроение"),
    ("eh-movie-frontier-cold", "Выживший"),
    ("eh-movie-twilight-musical", "Ла-Ла Ленд"),
    ("eh-movie-dons-office", "Крёстный отец"),
    ("eh-movie-rain-city", "Семь"),
    ("eh-movie-dreamhouse", "Барби"),
    ("eh-movie-midsummer", "Солнцестояние"),
]]

# file id -> (recipe applied to the .cube output, lift, gain)
TWEAKS = {
    # Drive: the .cube only shows on neon night shots. Add pink highlights, teal-navy shadows.
    "eh-movie-night-drive": (R(name="Драйв+", shadow_toe=-0.08, mid_contrast=1.12, crossover=0.28, saturation=1.10,
                                red_amber=-0.10, blue_cyan=0.20, skin_protect=0.75, shadow_warmth=-0.060,
                                shadow_tint=0.060, highlight_warmth=0.030, highlight_tint=0.045),
                             (0.0, 0.012, 0.040), (1.0, 0.93, 0.98)),
    # La La Land: violet-blue twilight shadows, golden highlights, brighter primaries.
    "eh-movie-twilight-musical": (R(name="Ла-Ла Ленд+", mid_contrast=1.06, crossover=0.28, saturation=1.12,
                                     blue_cyan=-0.12, sky_sat=0.15, skin_protect=0.80, shadow_warmth=-0.050,
                                     shadow_tint=0.060, highlight_warmth=0.045, highlight_tint=0.010),
                                  (0.030, 0.0, 0.050), (1.0, 0.98, 0.94)),
    # Amélie: the signature green-yellow cast with reds kept rich.
    "eh-movie-montmartre": (R(name="Амели+", mid_contrast=1.04, crossover=0.28, saturation=1.05, red_amber=-0.06,
                               green_olive=0.22, foliage_sat=0.25, foliage_luma=0.02, skin_protect=0.85,
                               shadow_tint=-0.070, highlight_warmth=0.030, highlight_tint=-0.030),
                            (0.0, 0.022, 0.005), (0.97, 1.0, 0.88)),
}
