# MakeTech 3MF Converter

Drop a `.3mf` model and get a project set up for your own Bambu Lab printer: material, nozzle, supports, speeds and build plate.

**[Open it in your browser](https://kmanou.github.io/maketech-3mf-converter/)** · **[Download for Windows](https://github.com/kmanou/maketech-3mf-converter/releases/latest)** · [Ελληνικά](#ελληνικά)

Models are processed on your computer and are not uploaded anywhere. The Windows app only reads a small version file from this project's website when it starts.

## What it does

- Converts projects made for another printer, or plain 3MF files, to 16 Bambu Lab printers with 0.4 or 0.6 nozzles.
- Uses Bambu Studio's own profiles for PLA, PETG, ABS, ASA and TPU filaments.
- Prints the support layers that touch the model in a different material (PLA with PETG, and the reverse), so supports come off cleanly. You can pick that material, and on printers with two nozzles which side prints the model.
- Suggests a 0.6 nozzle only for large, simple models. Thin walls, narrow gaps and parts that fit together stay on 0.4.
- Keeps the author's own settings, such as wall count and infill, and lists what changes.
- Shows the model in 3D with its supports (approximate) and the layers in the other material.
- Converts many files at once and remembers your settings. English and Greek, light and dark.
- Lets you keep, change or merge the colours of a multicolour model, including painted ones.
- Suggests turning a part when another side needs clearly less support.
- The Windows app also checks each file with your installed Bambu Studio before saving, compares real 0.4 and 0.6 print times, and tells you when a new version is out.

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
| `python tools/slice_test.py model.3mf` | Converts and slices for every printer |
| `npx @tauri-apps/cli@2 build` | Builds the Windows app (needs Rust) |

## License

[AGPL-3.0](LICENSE). The printer and filament profiles in `web/data` come from [Bambu Studio](https://github.com/bambulab/BambuStudio), which is also AGPL-3.0. The MakeTech name and logo are not covered by this license.

An independent project, not affiliated with or endorsed by Bambu Lab.

## Ελληνικά

Ρίχνεις ένα μοντέλο `.3mf` και παίρνεις project ρυθμισμένο για τον δικό σου εκτυπωτή Bambu Lab: υλικό, ακροφύσιο, support, ταχύτητες και πλάκα.

**[Άνοιξέ το στον browser](https://kmanou.github.io/maketech-3mf-converter/)** · **[Κατέβασέ το για Windows](https://github.com/kmanou/maketech-3mf-converter/releases/latest)**

- Τα μοντέλα μένουν στον υπολογιστή σου.
- Οι στρώσεις του support που ακουμπούν το μοντέλο τυπώνονται με άλλο υλικό (PLA με PETG και αντίστροφα), για να ξεκολλάει καθαρά.
- Προτείνει 0.6 μόνο σε μεγάλα και απλά μοντέλα.
- Κρατάς, αλλάζεις ή ενώνεις τα χρώματα ενός πολύχρωμου μοντέλου.
- Προτείνει να γυρίσει ένα κομμάτι, όταν έτσι θέλει αισθητά λιγότερο support.
- Το πρόγραμμα Windows ελέγχει το αρχείο με το Bambu Studio που έχεις πριν το αποθηκεύσει, συγκρίνει χρόνους για 0.4 και 0.6 και ειδοποιεί για νέα έκδοση.
- Πριν τυπώσεις, άνοιξε το αρχείο στο Bambu Studio, πάτα Slice και δες το preview.

[MakeTech](https://www.maketech.eu)
