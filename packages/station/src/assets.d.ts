/** A picture imported by the station app or a feature's station surface: Metro native gives an asset number, Expo web its URL and size, vite (the station's tests) a URL. */
declare module '*.jpg' {
  const image: number | string | { readonly uri: string };
  export default image;
}

declare module '*.png' {
  const image: number | string | { readonly uri: string };
  export default image;
}

declare module '*.webp' {
  const image: number | string | { readonly uri: string };
  export default image;
}

/** A font file the kit bundles (kit/fonts): an asset Expo's useFonts loads. */
declare module '*.ttf' {
  const font: number | string | { readonly uri: string };
  export default font;
}
