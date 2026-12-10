# Même comparaison que Compare-Data.ps1, en quelques dixièmes de seconde au lieu d'une dizaine de secondes par fichier :
# ignore la clé "maj" (à tous les niveaux) et l'ordre des clés et des listes.
# Usage : python Compare-Data.py ancien.json nouveau.json   -> écrit "identique" ou "different"
import json, os, sys

def canon(v):
    if isinstance(v, dict):
        return '{' + ','.join(json.dumps(k) + ':' + canon(v[k]) for k in sorted(v) if k != 'maj') + '}'
    if isinstance(v, list):
        return '[' + ','.join(sorted(canon(x) for x in v)) + ']'
    return json.dumps(v, ensure_ascii=False)

def read(f):
    if not os.path.exists(f) or os.path.getsize(f) == 0:
        return ''
    with open(f, encoding='utf-8-sig') as h:
        return canon(json.load(h))

print('identique' if read(sys.argv[1]) == read(sys.argv[2]) else 'different')
