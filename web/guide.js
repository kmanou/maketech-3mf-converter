// The guide shown in the app. tools/build_guide.py makes the PDF files from the same text.
export const GUIDE = {
  el: {
    title: "Οδηγίες χρήσης", steps: [
      ["Διάλεξε εκτυπωτή", "Πες ποιον εκτυπωτή έχεις, τι μέγεθος ακροφυσίου φοράει και τι τύπο έχει κάθε κεφαλή. Το λες μία φορά και η εφαρμογή το θυμάται."],
      ["Βάλε το αρχείο σου", "Ρίξε ένα ή περισσότερα .3mf ή .stl. Τα μοντέλα μένουν στον υπολογιστή σου."],
      ["Διάλεξε υλικό", "Πάτα το υλικό και μετά το ακριβές νήμα που έχεις φορτώσει. Κάθε αρχείο στην ουρά μπορεί να έχει άλλο."],
      ["Πες τι σε νοιάζει", "Το «Έξυπνο» κάνει για τα περισσότερα μοντέλα. Το «Όψη» έχει λεπτότερες στρώσεις, το «Ταχύτητα» τελειώνει νωρίτερα και το «Αντοχή» κάνει πιο γερά κομμάτια."],
      ["Κράτα καθαρή την κάτω πλευρά", "Βάλε άλλο υλικό στην κορυφή του support, εκεί που στηρίζει το μοντέλο, και στη βάση του, όταν πατάει πάνω στο μοντέλο. Έτσι ξεκολλάει εύκολα. Σε ABS και ASA χρειάζεται Bambu Support for ABS, γι' αυτό εκεί ξεκινάει κλειστό."],
      ["Άνοιξέ το στο Bambu Studio", "Πάτα Slice, δες το preview και μετά τύπωσε. Η εφαρμογή δεν στέλνει τίποτα στον εκτυπωτή."]],
    more: [
      ["Πριν στείλεις την εκτύπωση", ["Στέγνωσε και τα δύο νήματα.", "Πλύνε την πλάκα με νερό και σαπούνι πιάτων.", "Δες στο Bambu Studio ποιο νήμα πάει σε ποια κεφαλή.", "Βάλε On στο Bed Leveling και στο Flow Dynamics. Με δύο κεφαλές, και στο Nozzle Offset Calibration."]],
      ["Κεφαλές και ακροφύσια", ["Μία κεφαλή: το δεύτερο υλικό θέλει AMS και προσθέτει χρόνο σε κάθε αλλαγή.", "Δύο κεφαλές: η μία τυπώνει το μοντέλο και η άλλη την επαφή του support.", "H2C, P3C και H3C: όρισε τι ακροφύσιο έχει κάθε θέση, ή βάλε την κενή.", "Το μέγεθος είναι ίδιο σε όλες τις κεφαλές, όπως στα προφίλ της Bambu."]],
      ["Δοκιμαστικό κομμάτι", ["Θέλει λιγότερο από μία ώρα με ακροφύσιο 0.4 στους περισσότερους εκτυπωτές.", "Το λεπτό τετράγωνο δείχνει αν κολλάει η πρώτη στρώση.", "Το ράφι δείχνει αν ξεκολλάει καθαρά το support."]],
      ["Κάτι πήγε στραβά", ["Διάλεξε τι έπαθε η εκτύπωση και κάνε πρώτα τους ελέγχους της λίστας.", "Μετά φτιάξε νέο αρχείο με τη διόρθωση, ή δοκίμασέ την πρώτα στο μικρό κομμάτι."]],
      ["Χρόνος και κόστος (Windows και Mac)", ["Ο χρόνος και τα γραμμάρια έρχονται από το Bambu Studio που έχεις στον υπολογιστή.", "Στο «Οι τιμές μου» βάζεις δικές σου τιμές για νήμα, ρεύμα, φθορά, εργασία και κέρδος."]],
      ["Πολλά αρχεία μαζί", ["Το «Ίδιες ρυθμίσεις σε όλα» αντιγράφει τις ρυθμίσεις του ανοιχτού αρχείου στα υπόλοιπα.", "Το «Οι ρυθμίσεις μου» κρατάει συνδυασμούς που χρησιμοποιείς συχνά."]]],
  },
  en: {
    title: "User guide", steps: [
      ["Choose your printer", "Say which printer you have, its nozzle size and the nozzle type on each head. You do this once and the app remembers it."],
      ["Add your file", "Drop one or more .3mf or .stl files. Models stay on your computer."],
      ["Choose the material", "Pick the material, then the exact filament you have loaded. Each file in the queue can use a different one."],
      ["Choose what matters", "Smart suits most models. Looks uses finer layers, Speed finishes sooner and Strength makes tougher parts."],
      ["Keep the underside clean", "Use another material at the top of the support, where it holds the model, and at its base when it stands on the model. It then comes off easily. ABS and ASA need Bambu Support for ABS, so there it starts off."],
      ["Open it in Bambu Studio", "Press Slice, check the preview, then print. The app sends nothing to the printer."]],
    more: [
      ["Before you send the print", ["Dry both filaments.", "Wash the plate with water and dish soap.", "Check in Bambu Studio which filament goes to which head.", "Turn on Bed Leveling and Flow Dynamics. With two heads, also Nozzle Offset Calibration."]],
      ["Heads and nozzles", ["One head: a second material needs an AMS and adds time at every change.", "Two heads: one prints the model, the other the support contact.", "H2C, P3C and H3C: set which nozzle is in each position, or mark it empty.", "The size is the same on every head, as in Bambu's own profiles."]],
      ["Test piece", ["It takes less than an hour with a 0.4 nozzle on most printers.", "The thin square shows whether the first layer sticks.", "The shelf shows whether the support comes off cleanly."]],
      ["Something went wrong", ["Choose what happened and go through the checks first.", "Then make a new file with the correction, or try it on the small piece first."]],
      ["Time and cost (Windows and Mac)", ["Time and grams come from the Bambu Studio on your computer.", "Under My prices you set your own prices for filament, electricity, wear, labour and profit."]],
      ["Many files at once", ["Same settings for all copies the open file's settings to the others.", "My settings keeps combinations you use often."]]],
  },
};
