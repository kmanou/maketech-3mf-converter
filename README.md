# MakeTech 3MF Converter

Drop a `.3mf` or `.stl` model and get a project set up for your own Bambu Lab printer: material, nozzle, supports, speeds and build plate.

**[Open it in your browser](https://kmanou.github.io/maketech-3mf-converter/)** · **[Download for Windows or Mac](https://github.com/kmanou/maketech-3mf-converter/releases/latest)** · [Guide (PDF)](https://kmanou.github.io/maketech-3mf-converter/guide/MakeTech-3MF-Converter-en.pdf) · [Ελληνικά](#ελληνικά)

Models are processed on your computer and are not uploaded anywhere. The desktop app only reads a small version file from this project's website when it starts.

## What it does

- Converts projects made for another printer, plain 3MF files and STL files, to 16 Bambu Lab printers with 0.2, 0.4, 0.6 or 0.8 nozzles.
- Knows the heads of every printer. You set the nozzle type on each one (Standard, High Flow, TPU High Flow, E3D High Flow, TPU285), or mark a position empty on printers that change nozzles.
- Uses Bambu Studio's own profiles for PLA, PETG, ABS, ASA and TPU filaments.
- Prints the support layers that touch the model in a different material (PLA with PETG, and the reverse), so supports come off cleanly. It does so at the top of the support and at its base, when it stands on the model. You can pick that material, and on printers with two nozzles which side prints the model.
- Suggests a 0.6 nozzle only for large, simple models. Thin walls, narrow gaps and parts that fit together stay on 0.4.
- Keeps the author's own settings, such as wall count and infill, and lists what changes.
- Shows the model in 3D with its supports (approximate) and the layers in the other material.
- Keeps a queue where every file has its own settings, or copies one file's settings to all. A step-by-step mode helps the first time.
- Has a small test piece, and makes a corrected file when a print goes wrong: loose first layer, stuck support, rough underside, strings or lifted corners.
- Remembers your settings. English and Greek, light and dark, with a guide in both languages.
- Lets you keep, change or merge the colours of a multicolour model, including painted ones.
- Suggests turning a part when another side needs clearly less support.
- The app for Windows and Mac also checks each file with your installed Bambu Studio before saving, compares real 0.4 and 0.6 print times, works out the cost with your own prices for filament, electricity, wear, labour and profit, and opens the file in Bambu Studio. It never sends anything to a printer. It tells you when a new version is out.

## Before you print

The result is a project, not G-code. Open it in Bambu Studio, press **Slice** and check the preview. Dry the filaments, and check which filament goes to which nozzle.

On printers with one nozzle, a second support material needs an AMS and adds time and waste, so it is off by default there.

## Status

Converted projects were sliced with Bambu Studio 2.9.2 for all 16 printers. They have not been test-printed on every printer. Please report problems in [Issues](https://github.com/kmanou/maketech-3mf-converter/issues).

## Development

`web/` is a static site without a build step: `python -m http.server --directory web`.

| Command | What it does |
|---|---|
| `python tools/build_data.py` | Rebuilds `web/data` from an installed Bambu Studio |
| `node tools/convert-cli.mjs in.3mf out.3mf '{"printer":"p1s"}'` | Converts one file |
| `python tools/slice_test.py model.3mf` | Converts and slices for every printer (`piece` uses the test piece) |
| `python tools/build_guide.py` | Makes the PDF guides from `web/guide.js` |
| `python tools/ui_test.py webkit` | Goes through the screens in a browser engine |
| `npx @tauri-apps/cli@2 build` | Builds the desktop app on Windows or Mac (needs Rust) |

## License

[AGPL-3.0](LICENSE). The printer and filament profiles in `web/data` come from [Bambu Studio](https://github.com/bambulab/BambuStudio), which is also AGPL-3.0. Icons are from [Lucide](https://lucide.dev), ISC license. The MakeTech name, logo and app icon are not covered by this license.

An independent project, not affiliated with or endorsed by Bambu Lab.

## Ελληνικά

Ρίχνεις ένα μοντέλο `.3mf` ή `.stl` και παίρνεις project ρυθμισμένο για τον δικό σου εκτυπωτή Bambu Lab: υλικό, ακροφύσιο, support, ταχύτητες και πλάκα.

**[Άνοιξέ το στον browser](https://kmanou.github.io/maketech-3mf-converter/)** · **[Κατέβασέ το για Windows ή Mac](https://github.com/kmanou/maketech-3mf-converter/releases/latest)** · [Οδηγίες σε PDF](https://kmanou.github.io/maketech-3mf-converter/guide/MakeTech-3MF-Converter-el.pdf)

- Τα μοντέλα μένουν στον υπολογιστή σου.
- Οι στρώσεις του support που ακουμπούν το μοντέλο τυπώνονται με άλλο υλικό (PLA με PETG και αντίστροφα), για να ξεκολλάει καθαρά. Ισχύει στην κορυφή του support και στη βάση του, όταν πατάει πάνω στο μοντέλο.
- Ορίζεις μέγεθος ακροφυσίου (0.2, 0.4, 0.6, 0.8) και τύπο για κάθε κεφαλή του εκτυπωτή σου.
- Κάθε αρχείο στην ουρά έχει δικές του ρυθμίσεις, και την πρώτη φορά σε καθοδηγεί βήμα βήμα.
- Έχει δοκιμαστικό κομμάτι, και φτιάχνει διορθωμένο αρχείο όταν κάτι πάει στραβά.
- Προτείνει 0.6 μόνο σε μεγάλα και απλά μοντέλα.
- Κρατάς, αλλάζεις ή ενώνεις τα χρώματα ενός πολύχρωμου μοντέλου.
- Προτείνει να γυρίσει ένα κομμάτι, όταν έτσι θέλει αισθητά λιγότερο support.
- Η εφαρμογή για Windows και Mac ελέγχει το αρχείο με το Bambu Studio που έχεις πριν το αποθηκεύσει, συγκρίνει χρόνους για 0.4 και 0.6, υπολογίζει κόστος με τις δικές σου τιμές, ανοίγει το αρχείο στο Bambu Studio χωρίς να στέλνει τίποτα στον εκτυπωτή και ειδοποιεί για νέα έκδοση.
- Πριν τυπώσεις, άνοιξε το αρχείο στο Bambu Studio, πάτα Slice και δες το preview.

[MakeTech](https://www.maketech.eu)
