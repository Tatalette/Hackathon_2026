"""Écriture d'un tableau de comparaison en CSV ou en classeur OpenDocument (.ods).

L'ODS est écrit directement (archive ZIP de fichiers XML, module ``zipfile`` standard) : aucune
bibliothèque à installer. Dans l'ODS, la cellule « Différence » est sur fond rouge si elle est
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
TYPE_ODS = "application/vnd.oasis.opendocument.spreadsheet"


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
    """Cellule texte, ou nombre (valeur réelle, affichée avec deux décimales)."""
    if nombre is not None:
        attributs = f'table:style-name="{style}" office:value-type="float" office:value="{nombre}"'
    else:
        attributs = f'table:style-name="{style}" office:value-type="string"'
    return f'<table:table-cell {attributs}><text:p>{escape(texte)}</text:p></table:table-cell>'


MANIFESTE = f"""<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">
 <manifest:file-entry manifest:full-path="/" manifest:media-type="{TYPE_ODS}"/>
 <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
 <manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
</manifest:manifest>"""

ESPACES = ('xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" '
           'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" '
           'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" '
           'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" '
           'xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0" '
           'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" '
           'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" '
           'office:version="1.3"')

POLICES = ('<office:font-face-decls><style:font-face style:name="Liberation Sans" '
           'svg:font-family="&apos;Liberation Sans&apos;" style:font-family-generic="swiss"/></office:font-face-decls>')

STYLES = f"""<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles {ESPACES}>
 {POLICES}
 <office:styles>
  <style:default-style style:family="table-cell">
   <style:text-properties style:font-name="Liberation Sans" fo:font-size="10pt"/>
  </style:default-style>
 </office:styles>
</office:document-styles>"""

#: Format des nombres : deux décimales.
FORMAT_NOMBRE = ('<number:number-style style:name="N2"><number:number number:decimal-places="2" '
                 'number:min-decimal-places="2" number:min-integer-digits="1"/></number:number-style>')


def _style_cellule(nom: str, fond: str, gras: bool = False, nombre: bool = False) -> str:
    texte = '<style:text-properties fo:font-weight="bold"/>' if gras else ""
    format_ = ' style:data-style-name="N2"' if nombre else ""
    return (f'<style:style style:name="{nom}" style:family="table-cell"{format_}>'
            f'<style:table-cell-properties fo:background-color="{fond}" fo:padding="0.05cm" '
            f'fo:border="0.5pt solid #9aa5b5"/>{texte}</style:style>')


def _style_colonne(nom: str, largeur: str) -> str:
    return (f'<style:style style:name="{nom}" style:family="table-column">'
            f'<style:table-column-properties style:column-width="{largeur}"/></style:style>')


def _rangee(cellules: list[str]) -> str:
    return "<table:table-row>" + "".join(cellules) + "</table:table-row>"


def ods_comparaison(titre: str, details: list[str], entetes: list[str], lignes: list[LigneComparaison]) -> bytes:
    """Classeur OpenDocument : feuille « Comparaison » (le tableau, la différence colorée) et
    feuille « Informations » (titre et lignes de détail)."""
    styles_auto = "".join([
        FORMAT_NOMBRE,
        _style_colonne("ColRepere", "2.4cm"),
        _style_colonne("ColValeur", "3.4cm"),
        _style_colonne("ColTexte", "18cm"),
        '<style:style style:name="Titre" style:family="table-cell">'
        '<style:text-properties fo:font-size="13pt" fo:font-weight="bold"/></style:style>',
        '<style:style style:name="Texte" style:family="table-cell"/>',
        _style_cellule("Entete", FOND_ENTETE, gras=True),
        _style_cellule("Cellule", FOND_NUL),
        _style_cellule("Nombre", FOND_NUL, nombre=True),
        _style_cellule("CelluleNulle", FOND_NUL, nombre=True),
        _style_cellule("CelluleNegative", FOND_NEGATIF, nombre=True),
        _style_cellule("CellulePositive", FOND_POSITIF, nombre=True),
    ])
    nb_reperes = len(entetes) - 3
    rangees = []
    for lg in lignes:
        cellules = [_cellule(r) for r in lg.reperes]
        cellules += [_cellule(_nombre_fr(v), "Nombre", v) for v in (lg.valeur_1, lg.valeur_2)]
        cellules.append(_cellule(_nombre_fr(lg.difference), _fond(lg.difference), lg.difference))
        rangees.append(_rangee(cellules))
    comparaison = (
        '<table:table table:name="Comparaison">'
        + f'<table:table-column table:style-name="ColRepere" table:number-columns-repeated="{nb_reperes}"/>'
        + '<table:table-column table:style-name="ColValeur" table:number-columns-repeated="3"/>'
        + "<table:table-header-rows>" + _rangee([_cellule(e, "Entete") for e in entetes])
        + "</table:table-header-rows>"
        + "".join(rangees)
        + "</table:table>"
    )
    informations = (
        '<table:table table:name="Informations"><table:table-column table:style-name="ColTexte"/>'
        + _rangee([_cellule(titre, "Titre")])
        + "".join(_rangee([_cellule(d, "Texte")]) for d in details)
        + "</table:table>"
    )
    contenu = (f'<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content {ESPACES}>'
               f"{POLICES}<office:automatic-styles>{styles_auto}</office:automatic-styles>"
               f"<office:body><office:spreadsheet>{comparaison}{informations}</office:spreadsheet>"
               "</office:body></office:document-content>")
    tampon = io.BytesIO()
    with zipfile.ZipFile(tampon, "w") as z:
        # Le type MIME doit être le premier fichier, non compressé.
        z.writestr(zipfile.ZipInfo("mimetype"), TYPE_ODS, compress_type=zipfile.ZIP_STORED)
        z.writestr("META-INF/manifest.xml", MANIFESTE, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr("styles.xml", STYLES, compress_type=zipfile.ZIP_DEFLATED)
        z.writestr("content.xml", contenu, compress_type=zipfile.ZIP_DEFLATED)
    return tampon.getvalue()
