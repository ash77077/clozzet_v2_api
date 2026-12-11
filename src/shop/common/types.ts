export interface Localized<T = string> {
  hy: T;
  en?: T;
  ru?: T;
}

export interface ShopImage {
  url: string;
  publicId: string;
  width: number;
  height: number;
  alt?: Localized<string>;
}
