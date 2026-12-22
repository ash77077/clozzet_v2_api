// Slug generation: transliterate Armenian/Russian to Latin, lowercase, hyphenate.
export function generateSlug(text: string): string {
  const hy: Record<string, string> = {
    'ա':'a','բ':'b','գ':'g','դ':'d','ե':'e','զ':'z','է':'e','ը':'y','թ':'t','ժ':'zh',
    'ի':'i','լ':'l','խ':'kh','ծ':'ts','կ':'k','հ':'h','ձ':'dz','ղ':'gh','ճ':'ch',
    'մ':'m','յ':'y','ն':'n','շ':'sh','ո':'o','չ':'ch','պ':'p','ջ':'j','ռ':'r',
    'ս':'s','վ':'v','տ':'t','ր':'r','ց':'ts','ու':'u','փ':'p','ք':'k','օ':'o','ֆ':'f',
    'և':'ev',
    'Ա':'a','Բ':'b','Գ':'g','Դ':'d','Ե':'e','Զ':'z','Է':'e','Ը':'y','Թ':'t','Ժ':'zh',
    'Ի':'i','Լ':'l','Խ':'kh','Ծ':'ts','Կ':'k','Հ':'h','Ձ':'dz','Ղ':'gh','Ճ':'ch',
    'Մ':'m','Յ':'y','Ն':'n','Շ':'sh','Ո':'o','Չ':'ch','Պ':'p','Ջ':'j','Ռ':'r',
    'Ս':'s','Վ':'v','Տ':'t','Ր':'r','Ց':'ts','Փ':'p','Ք':'k','Օ':'o','Ֆ':'f',
  };
  const ru: Record<string, string> = {
    'а':'a','б':'b','в':'v','г':'g','д':'d','е':'e','ё':'yo','ж':'zh','з':'z',
    'и':'i','й':'y','к':'k','л':'l','м':'m','н':'n','о':'o','п':'p','р':'r',
    'с':'s','т':'t','у':'u','ф':'f','х':'kh','ц':'ts','ч':'ch','ш':'sh','щ':'sch',
    'ъ':'','ы':'y','ь':'','э':'e','ю':'yu','я':'ya',
    'А':'a','Б':'b','В':'v','Г':'g','Д':'d','Е':'e','Ё':'yo','Ж':'zh','З':'z',
    'И':'i','Й':'y','К':'k','Л':'l','М':'m','Н':'n','О':'o','П':'p','Р':'r',
    'С':'s','Т':'t','У':'u','Ф':'f','Х':'kh','Ц':'ts','Ч':'ch','Ш':'sh','Щ':'sch',
    'Ъ':'','Ы':'y','Ь':'','Э':'e','Ю':'yu','Я':'ya',
  };
  const map: Record<string, string> = { ...hy, ...ru };

  // Handle the Armenian digraph "ու" first (two chars → "u") before per-char mapping.
  const input = (text ?? '').replace(/ու/g, 'u').replace(/Ու/g, 'U').replace(/ՈՒ/g, 'U');

  return input
    .split('').map((c) => (map[c] !== undefined ? map[c] : c)).join('')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Generate SKU: <CAT3>-<PROD4>-<COLOR3>-<SIZE> uppercase.
export function generateSku(
  catSlug: string,
  prodSlug: string,
  colorKey: string,
  size: string,
): string {
  const cat = catSlug.replace(/-/g, '').toUpperCase().slice(0, 3).padEnd(3, 'X');
  const prod = prodSlug.replace(/-/g, '').toUpperCase().slice(0, 4).padEnd(4, 'X');
  const col = colorKey.replace(/-/g, '').toUpperCase().slice(0, 3).padEnd(3, 'X');
  return `${cat}-${prod}-${col}-${size.toUpperCase()}`;
}

// Compute per-variant availability based on stock and fallback policy.
export function computeAvailability(stock: number, whenOutOfStock: string): string {
  return stock > 0 ? 'in_stock' : whenOutOfStock;
}

// Resolve a localized field: return lang value or fall back to hy.
export function resolveLocalized<T>(
  obj: { hy: T; en?: T; ru?: T } | undefined,
  lang: string,
): T | undefined {
  if (!obj) return undefined;
  const value = (obj as any)[lang];
  return value !== undefined && value !== null && value !== '' ? value : obj.hy;
}
