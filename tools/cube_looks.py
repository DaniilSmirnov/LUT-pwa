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
"""

EDITOR_HUB = {
    "author": "Editor Hub",
    "license": "CC0 1.0",
    "page": "https://editor-hub.com/assets/luts",
    "base": "https://editor-hub.com/luts/",
}

SCREEN = "Кино и сериалы"

# (file id on Editor Hub, our name, group). Our id is the file id.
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
