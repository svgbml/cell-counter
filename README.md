# Cellenteller

Telt cellen op microscoopfoto's: fluorescerende kernen, gekleurde cellen, ongekleurde cellen in fasecontrast en bloeduitstrijkjes. Het programma omlijnt elke cel en splitst cellen die elkaar raken. Fouten verbeter je door op de foto te klikken.

*English: counts cells in microscope photos (fluorescent, stained, unstained or blood smears), splits touching cells and lets you correct the result by clicking. Runs offline in your browser; use the English button at the top right.*

<!-- screenshots:start -->
<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/overview-dark.png"><img src="docs/screenshots/overview.png" alt="Het voorbeeld in Cellenteller: levende en dode cellen omlijnd en geteld" width="1200"></picture>

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/smear-dark.png"><img src="docs/screenshots/smear.png" alt="Een getekend bloeduitstrijkje: rode bloedcellen, witte bloedcellen en bloedplaatjes apart geteld" width="1200"></picture>
<!-- screenshots:end -->

## Gebruiken

1. Download `Cell-Counter.html` bij [Releases](../../releases/latest).
2. Dubbelklik op het bestand. Het opent in je browser.
3. Sleep één of meer foto's in het venster.

Installeren is niet nodig. Op het startscherm staat een getekend voorbeeld met 150 en 96 cellen, en een getekend bloeduitstrijkje.

## Wat het kan

- Meer foto's tegelijk tellen, met totaal, gemiddelde en standaarddeviatie
- Cellen toevoegen, weghalen en in vier groepen delen, zoals levend en dood
- Na een paar voorbeelden de rest van de cellen op kleur verdelen
- In een bloeduitstrijkje rode bloedcellen, witte bloedcellen en bloedplaatjes apart tellen, ook als rode cellen over elkaar liggen
- Een telgebied tekenen, met drie regels voor cellen op de rand
- Cellen per mm² en maten in µm; de schaal komt uit ImageJ- en OME-TIFF of vul je zelf in
- JPG, PNG, WebP en TIFF lezen, ook 16 bit en met meer lagen
- Opslaan als overzicht (CSV), lijst met alle cellen (CSV) en foto met telling (PNG)

## Hoe goed telt het?

Kijk elke telling na. Deze foto's zijn niet gebruikt om het programma in te stellen, en alle instellingen stonden op automatisch:

| Foto's | Aantal | Cellen volgens de makers | Geteld | Afwijking per foto (mediaan) |
| --- | --- | --- | --- | --- |
| Fluorescerende kernen ([DSB 2018](https://doi.org/10.1038/s41592-019-0612-7), [selectie van StarDist](https://github.com/stardist/stardist/releases/tag/0.1.0)) | 50 | 2460 | 2277 | 7% |
| Ongekleurd, rond: SK-BR-3 ([LIVECell](https://doi.org/10.1038/s41592-021-01249-6)) | 8 | 2551 | 2447 | 4% |
| Ongekleurd, klein en in klonten: BV-2 (LIVECell) | 8 | 2850 | 2976 | 9% |
| Ongekleurd, uitgespreid: A172 (LIVECell) | 8 | 1495 | 1731 | 26% |

- Het totaal kan kloppen terwijl losse cellen fout zijn, omdat gemiste en dubbel getelde cellen tegen elkaar wegvallen. Bij A172 lagen de omlijningen meestal niet goed.
- Op een BV-2-foto met maar 2 cellen telde het programma er ruim 80. Vuil en ruis tellen op een bijna lege foto dus mee.

### Bloeduitstrijkjes

Kies bij *De cellen zijn* de stand "bloed, in een gekleurd uitstrijkje". De tabel laat zien hoeveel van de cellen die de makers aanwezen het programma terugvond:

| Foto's | Aantal | Rode bloedcellen | Witte bloedcellen | Bloedplaatjes |
| --- | --- | --- | --- | --- |
| Dicht, veel overlap ([Aslan](https://github.com/draaslan/blood-cell-detection-dataset)) | 50 | 1057 van 1194 (89%) | 51 van 54 | niet aangewezen |
| Dik en dun door elkaar ([BCCD](https://github.com/Shenggan/BCCD_Dataset)) | 72 | 749 van 805 (93%) | 71 van 71 | 52 van 69 (75%) |
| Weinig overlap ([Chula RBC-12](https://github.com/Chula-PIC-Lab/Chula-RBC-12-Dataset)) | 19 | 1831 van 1833 (99,9%) | niet aangewezen | niet aangewezen |

- De gewone stand voor donkere cellen vond op dezelfde foto's 56%, 81% en 98% van de rode bloedcellen, en geen aparte bloedplaatjes.
- Alleen bij Aslan is bijna elke cel aangewezen. Daar telde het 31 rode cellen te veel, vooral cellen die in tweeën waren gedeeld. Bij BCCD en Chula ontbreken veel aanwijzingen, dus daar is niet te zeggen hoeveel het te veel telt. Van Chula zijn alleen de foto's met minstens 75 aanwijzingen gebruikt.
- De testfoto's zijn twee keer gemeten: na de eerste meting (bij BCCD 32 van 69 bloedplaatjes) is het zoeken naar bloedplaatjes verbeterd op de oefenfoto's.
- Het mist cellen die bijna helemaal onder een andere liggen. Vuil en kleurkorrels kunnen als witte cel of bloedplaatje meetellen.
- Het verdeelt witte bloedcellen niet in soorten en herkent geen parasieten of afwijkende vormen. Niet bedoeld voor diagnostiek.

De instellingen zijn gekozen op andere foto's uit dezelfde sets. Andere microscopen, kleuringen en celsoorten zijn niet getest.

## Waar je op moet letten

- Zet eerst de diameter goed als een telling niet klopt. Daarna helpen *Gevoeligheid* en *Cellen splitsen*.
- Een staafvormige cel die meer dan twee keer zo lang als breed is, kan in stukken worden gesplitst. Zet dan *Cellen splitsen* lager.
- Foto's breder of hoger dan 4096 pixels worden verkleind. `.czi`, `.lif`, `.nd2` en BigTIFF worden niet gelezen.
- Tellen in een telkamer, met cellen per ml, kan in [Labkit](https://github.com/svgbml/labkit_public).
- Getest in Chromium. Niet getest in Firefox en Safari.

## Internet en updates

Je bestanden blijven op je eigen computer. Zodra je een bestand opent, blokkeert de browser elke verbinding. Het kijkt hoogstens één keer per dag bij GitHub of er een nieuwe versie is; uitzetten kan bij *Uitleg*. Met *Bijwerken* vervangt het zichzelf in Chrome en Edge. In andere browsers download je zo het nieuwe bestand.

## Voor ontwikkelaars

JavaScript in één bestand, omdat het dan zonder installatie werkt en de browser de foto's al kan lezen. Er zijn geen dependencies. `calc.js` telt en meet, `smear.js` doet dat voor bloeduitstrijkjes, `tiff.js` leest TIFF, `app.js` is de interface, `text.js` bevat de teksten en `example.js` tekent het voorbeeld. De bestanden die met `kit` beginnen zijn in elke tool uit [tool-starter](https://github.com/svgbml/tool-starter) hetzelfde.

Zo telt het: achtergrond gelijkmaken, drempel volgens Otsu met een lokale grens op de helft van de helderheid van de cel, gaten vullen, en rakende cellen scheiden met een watershed op de [afstand tot de rand](https://doi.org/10.4086/toc.2012.v008a019). Bij ongekleurde cellen kijkt het naar hoeveel de helderheid wisselt en scheidt de lichte rand de cellen.

In een bloeduitstrijkje rekent het de kleuren eerst om naar optische dichtheid. Witte bloedcellen en bloedplaatjes houden rood licht tegen en rode bloedcellen bijna niet; daarop scheidt het ze. Voor rode bloedcellen zoekt het cirkels waarvan genoeg van de rand te zien is, ook als die rand binnen een andere cel ligt.

```
node --test        # tests
node build.js      # maakt dist/Cell-Counter.html
node look.js       # maakt schermafbeeldingen (heeft Playwright nodig)
node look-use.js   # gebruikt het programma in een echte browser (heeft Playwright nodig)
```

Nieuwe versie uitbrengen: verhoog `version` in `tool.js`, schrijf in `NOTES.md` wat er nieuw is en start bij *Actions* de workflow *Release*. Die maakt de release en zet het programma op de branch `program`, waar de updater kijkt.
