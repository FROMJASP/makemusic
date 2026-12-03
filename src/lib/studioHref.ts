// Adressen van een project in de studio. De server kent /studio/<id>; de
// statische studio in de app (vanaf 0.32.0) heeft geen pagina per id en zet het
// id in de query.

import { STATIC_STUDIO } from "@/lib/api";

export const projectHref = (id: string) => (STATIC_STUDIO ? `/studio/project?id=${id}` : `/studio/${id}`);
export const localHref = (id: string) => (STATIC_STUDIO ? `/studio/local?id=${id}` : `/studio/local/${id}`);
