"""Écriture d'un tableau de comparaison en CSV ou en document texte OpenDocument (.odt).

L'ODT est écrit directement (archive ZIP de fichiers XML, module ``zipfile`` standard) : aucune
bibliothèque à installer. Dans l'ODT, la cellule « Différence » est sur fond rouge si elle est
négative, vert si elle est positive, blanc si elle est nulle ; le CSV n'a pas de couleur.
"""

from __future__ import annotations

import io
import zipfile
from xml.sax.saxutils import escape

from .comparaison import LigneComparaison

FOND_NEGATIF = "#f4b6b6"
FOND_POSITIF = "#bfe5c4"
FOND_NUL = "#ffffff"
FOND_ENTETE = "#e8eef5"


def _nombre_fr(x: float | None) -> str:
    return "" if x is None else f"{x:.2f}".replace(".", ",")


def csv_comparaison(entetes: list[str], lignes: list[LigneComparaison]) -> bytes:
    """CSV « à la française » (séparateur ; et virgule décimale), en UTF-8 avec BOM pour Excel."""
    sortie = [";".join(entetes)]
    for lg in lignes:
        sortie.append(";".join([*lg.reperes, _nombre_fr(lg.valeur_1), _nombre_fr(lg.valeur_2),
                                _nombre_fr(lg.difference)]))
    return ("\ufeff" + "\r\n".join(sortie) + "\r\n").encode("utf-8")


def _fond(diff: float | None) -> str:
    if diff is None or diff == 0:
        return "CelluleNulle"
    return "CelluleNegative" if diff < 0 else "CellulePositive"


def _cellule(texte: str, style: str = "Cellule", nombre: float | None = None) -> str:
    attributs = f'table:style-name="{style}"'
    if nombre is not None:
        attributs += f' office:value-type="float" office:value="{nombre}"'
    else:
        attributs += ' office:value-type="string"'
    return f'<table:table-cell {attributs}><text:p>{escape(texte)}</text:p></table:table-cell>'


MANIFESTE = """<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">
 <manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/>
 <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
 <manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
</manifest:manifest>"""

ESPACES = ('xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" '
           'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" '
           'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" '
           'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" '
           'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" '
           'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" '
           'office:version="1.3"')

POLICES = ('<office:font-face-decls><style:font-face style:name="Liberation Sans" '
           'svg:font-family="&apos;Liberation Sans&apos;" style:font-family-generic="swiss"/></office:font-face-decls>')

STYLES = f"""<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles {ESPACES}>
 {POLICES}
 <office:styles>
  <style:default-style style:family="paragraph">
   <style:text-properties style:font-name="Liberation Sans" fo:font-size="10pt"/>
  </style:default-style>
 </office:styles>
</office:document-styles>"""


def _style_cellule(nom: str, fond: str, gras: bool = False) -> str:
    texte = '<style:text-properties fo:font-weight="bold"/>' if gras else ""
    return (f'<style:style style:name="{nom}" style:family="table-cell">'
            f'<style:table-cell-properties fo:background-color="{fond}" fo:padding="0.05cm" '
            f'fo:border="0.5pt solid #9aa5b5"/>{texte}</style:style>')


def odt_comparaison(titre: str, details: list[str], entetes: list[str], lignes: list[LigneComparaison]) -> bytes:
    """Document texte OpenDocument : titre, lignes de détail, puis le tableau coloré."""
    styles_auto = "".join([
        '<style:style style:name="Titre" style:family="paragraph">'
        '<style:text-properties fo:font-size="14pt" fo:font-weight="bold"/></style:style>',
        '<style:style style:name="Tableau" style:family="table">'
        '<style:table-properties style:width="17cm" table:align="left"/></style:style>',
        _style_cellule("Entete", FOND_ENTETE, gras=True),
        _style_cellule("Cellule", FOND_NUL),
        _style_cellule("CelluleNulle", FOND_NUL),
        _style_cellule("CelluleNegative", FOND_NEGATIF),
        _style_cellule("CellulePositive", FOND_POSITIF),
    ])
    rangees = ["<table:table-row>" + "".join(_cellule(e, "Entete") for e in entetes) + "</table:table-row>"]
    for lg in lignes:
        cellules = [_cellule(r) for r in lg.reperes]
        cellules += [_cellule(_nombre_fr(v), nombre=v) for v in (lg.valeur_1, lg.valeur_2)]
        cellules.append(_cellule(_nombre_fr(lg.difference), _fond(lg.difference), lg.difference))
        rangees.append("<table:table-row>" + "".join(cellules) + "</table:table-row>")
    corps = (
        f'<text:p text:style-name="Titre">{escape(titre)}</text:p>'
        + "".join(f"<text:p>{escape(d)}</text:p>" for d in details)
        + "<text:p/>"
        + '<table:table table:name="Comparaison" table:style-name="Tableau">'
        + f'<table:table-column table:number-columns-repeated="{len(entetes)}"/>'
        + "<table:table-header-rows>" + rangees[0] + "</table:table-header-rows>"
        + "".join(rangees[1:])
        + "</table:table>"
    )
    contenu = (f'<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content {ESPACES}>'
               f"{POLICES}<office:automatic-styles>{styles_auto}</office:automatic-styles>"
               f"<office:body><office:text>{corps}</office:text></office:body></office:document-content>")
    tampon = io.BytesIO()
    with zipfile.ZipFile(tampon, "w") as z:
        # Le type MIME doit être le premier fichier, non compressé.
        z.writestr(zipfile.ZipInfo("mimetype"), "application/vnd.oasis.opendocument.text",
                   compress_type=zipfile.ZIP_STORED)
        z.writestr("META-INF/manifest.xml", MANIFESTE, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr("styles.xml", STYLES, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr("content.xml", contenu, compress_type=zipfile.ZIP_DEFLATED)
    return tampon.getvalue()
