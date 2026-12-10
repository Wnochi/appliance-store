import type { Product, ProductPhoto } from '../../shared/domain/types';

export const productPhotos: Record<string, ProductPhoto> = {
  'P-001': { src: '/products/lg-air-conditioner.jpg', alt: 'LG white split-type Dual Inverter air conditioner', source: 'https://www.lg.com/ph/residential-air-conditioner/split-type-air-conditioners/hsn12isy/', representative: true },
  'P-005': { src: '/products/lg-refrigerator.jpg', alt: 'LG dark French door refrigerator', source: 'https://www.lg.com/ph/refrigerator/multi-door/rvf-x208mc/', representative: true },
  'P-009': { src: '/products/lg-washer.jpg', alt: 'LG silver AI Direct Drive front load washing machine', source: 'https://www.lg.com/ph/washer-dryers/front-load-washing-machines/fv1411s3p/', representative: true },
  'P-014': { src: '/products/lg-oled-tv.jpg', alt: 'LG OLED evo C3 television with stand', source: 'https://www.lg.com/ph/tv-soundbars/oled-evo/oled65c3psa/', representative: true },
};
export const photoFor = (product: Product) => product.photo === null ? undefined : product.photo || productPhotos[product.id];
