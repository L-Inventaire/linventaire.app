# En-têtes de sécurité

| Quoi | Où |
| --- | --- |
| CSP des pages (app, `/docs`, `/manuals`) | `<meta>` ajouté au build par `shared/vite/csp.ts` ; les services externes autorisés sont listés dans chaque `vite.config.ts` |
| CSP et en-têtes de l'API et des fichiers | `backend/src/services/security-headers.ts` |
| Interdiction d'afficher l'app dans une iframe, `Permissions-Policy`... (Docker) | `frontend/security-headers.conf` |
| Les mêmes en production (S3 + CloudFront) | `docs/cloudfront-security-headers.json`, à appliquer une fois (ci-dessous) |

Un service externe ajouté sans être déclaré dans la CSP est bloqué par le navigateur
(erreur « violates the following Content Security Policy directive » dans la console).
La CSP n'est pas active avec `yarn dev` : vérifier avec un build.

## CloudFront

`frame-ancestors` ne fonctionne pas dans un `<meta>`. Créer la politique une fois :

```bash
aws cloudfront create-response-headers-policy --response-headers-policy-config file://docs/cloudfront-security-headers.json
```

Puis, dans la console CloudFront, l'associer au comportement par défaut de la distribution
de l'app (Behaviors → Edit → Response headers policy).
