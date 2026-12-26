import cskLogoImg from '../../assets/logo.png';
import infosparkLogoImg from '../../assets/infospark-logo.jpg';
import type { InstituteBrand } from '../../services/brandPortal';

export function getBrandLogoSrc(brand: InstituteBrand): string {
  return brand === 'infospark' ? infosparkLogoImg : cskLogoImg;
}

export function getBrandLogoFallback(brand: InstituteBrand): string {
  return brand === 'infospark' ? './infospark-logo.jpg' : './logo.png';
}
