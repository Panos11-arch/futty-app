// A6b: react-native-qrcode-svg's own matrix and path helpers (no types ship
// with them). The share cards draw the QR as a plain <Path> in their own
// <Svg>, so it is always in the exported PNG. These are the package's
// internal files: re-check them when the package is upgraded (a guard test
// in lib/match/share-card.test.ts fails if they move or change).
declare module 'react-native-qrcode-svg/src/genMatrix' {
  export default function genMatrix(value: string, errorCorrectionLevel: 'L' | 'M' | 'Q' | 'H'): number[][];
}

declare module 'react-native-qrcode-svg/src/transformMatrixIntoPath' {
  export default function transformMatrixIntoPath(matrix: number[][], size: number): { cellSize: number; path: string };
}
