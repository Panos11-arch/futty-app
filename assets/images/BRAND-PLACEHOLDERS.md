# App icon and splash

The app icons and the launch screen follow the phone's light or dark mode (Panos, 16 December): black and white for Basic, mint (#00FF9C, `logoMint`) for Premium. The four `icon-*.png` files are the final artwork (opaque, pure #000000 / #FFFFFF / #00FF9C). Use them as they are: don't redraw or recolour them.

| File | Size | What it is |
| --- | --- | --- |
| `icon-light.png` | 1024 × 1024, opaque | Basic, light mode: black F and ball on white. iOS `ios.icon.light`, and the top-level `icon` |
| `icon-dark.png` | 1024 × 1024, opaque | Basic, dark mode: white F and ball on black. iOS `ios.icon.dark` |
| `icon-premium-light.png` | 512 × 512, opaque | Premium, light mode: mint F and ball on white. The Premium alternate icon's `light` (iOS). Needs a 1024 version: the plugin scales it up to 1024 when it builds |
| `icon-premium-dark.png` | 1024 × 1024, opaque | Premium, dark mode: mint F and ball on black. The Premium alternate icon's `dark` and `tinted` (iOS) |
| `android-icon-foreground.png` | 512 × 512, transparent | Basic adaptive icon foreground: the black F, inside the 66% safe zone, on the white background |
| `android-icon-background.png` | 512 × 512 | Basic adaptive icon background: solid white |
| `android-icon-premium-foreground.png` | 1024 × 1024, transparent | Premium adaptive icon foreground: the mint F, inside the safe zone, on black (`backgroundColor` #000000) |
| `android-icon-monochrome.png` | 432 × 432, transparent | Themed (monochrome) icon: the F as a white silhouette |
| `icon.png` | 1024 × 1024, opaque | The in-app logo for Basic players (`components/ui/futty-logo.tsx`, `components/auth-form.tsx`): the mint F on white. No longer an app icon |
| `favicon.png` | 48 × 48 | Web favicon: the logo on white |
| `splash-icon.png` | 1024 × 1024, transparent | The mint F: the source for `logo-premium.png` and `logo-mark.png`. Not the splash image |
| `splash-blank.png` | 512 × 512, fully transparent | The native launch screen's image: nothing, so the launch screen is a plain colour (the plugin needs an image for Android 12+) |
| `logo-premium.png` | 1024 × 1024, transparent corners | Premium logo (U9): the F (#00FF9C) on a black rounded square, the F the same size as in `icon.png` |
| `logo-mark.png` | 1024 × 1024, transparent | The F alone, for dark surfaces |

`android-icon-foreground.png` is made from `icon-light.png`, not redrawn: the white is made transparent (each pixel's alpha is how dark it is, the colour stays black), then the whole image is scaled to 428 × 428 and centred on 512 × 512, so the F sits where the old mint F sat. The Android Premium foreground and the monochrome icon already have the same F as the new artwork, so they are unchanged.

`logo-premium.png` and `logo-mark.png` are made from `splash-icon.png` (the F is not redrawn) by `node scripts/logo/run.mjs`, with the colours `logoMint` and `logoBlack` from `constants/futty-theme.ts`. Run it again after changing the splash F. In the app, `components/ui/futty-logo.tsx` shows `logo-premium.png` to Premium players and `icon.png` to everyone else.

The `expo-splash-screen` `backgroundColor` is white (#FFFFFF, `logoWhite`) in light mode and black (#000000, `logoBlack`) in dark mode, with no logo: the launch animation (`components/launch/kickoff-splash.tsx`) draws the logo after it. `userInterfaceStyle` is `automatic`, so iOS uses the dark launch screen in dark mode.

To change the icons again, replace these PNGs with the same names and sizes. New icons and a new splash need a new build.
