# OMR Studio Pro

Browser-based, high-accuracy OMR Sheet Checker & A4 Printable OMR Generator built for GitHub + Vercel deployment.

## Accuracy & Anti-Error Features
1. **4-Point Perspective Homography Correction**: Automatically detects 4 corner fiducial squares (or lets you drag 4 corner handles) to mathematically flatten tilted/skewed mobile photos before reading bubbles.
2. **Adaptive Local Contrast Normalization**: Measures each bubble's inner core darkness against its surrounding white-paper ring, eliminating false positives from uneven classroom shadows or camera flash.
3. **Double-Mark & Faint-Mark Review Queue**: Automatically flags double-marked or low-confidence bubbles in amber for 1-click manual verification.
4. **Printable A4 OMR Generator**: Print your own OMR sheets with built-in alignment markers, plus CSV (Excel-ready) batch export.

## Deploy to GitHub & Vercel
1. Upload the files in this folder (`public/`, `vercel.json`, `README.md`) to a GitHub repository.
2. Go to [Vercel](https://vercel.com), click **Add New Project**, and import your GitHub repository.
3. Keep Framework Preset as **Other** (or set Output Directory to `public`) and click **Deploy**.
