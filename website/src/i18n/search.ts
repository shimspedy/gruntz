import type { SiteSearchProps } from '../components/react/SiteSearch';
import type { Lang } from './content';

/** Words for the search box, shared by the homepage and the 404 page. */
export function siteSearchProps(lang: Lang): SiteSearchProps {
  const es = lang === 'es';
  return {
    examples: ['0311', 'E-5', 'Purple Heart', 'PFT'],
    labels: es ? {
      label: 'Buscar en Gruntz', placeholder: 'MOS, rango, medalla o prueba…', tryOne: 'Prueba:',
      loading: 'Cargando la búsqueda…', failed: 'La búsqueda no se pudo cargar. Escribe de nuevo para reintentar o usa los enlaces de abajo.',
      none: 'No hay resultados. Prueba con un código o una palabra más corta, en inglés.',
      one: '1 resultado', many: '{n} resultados', more: 'Los {shown} primeros de {n} resultados. Añade otra palabra para acotar.',
    } : {
      label: 'Search Gruntz', placeholder: 'MOS, rank, medal or test…', tryOne: 'Try:',
      loading: 'Loading search…', failed: 'Search didn’t load. Type again to retry, or use the links below.',
      none: 'Nothing matches. Try a code or a shorter word.',
      one: '1 result', many: '{n} results', more: 'Top {shown} of {n} results. Add a word to narrow it down.',
    },
  };
}
