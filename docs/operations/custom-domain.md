# Custom domain

The full build lets the operator set one verified public HTTPS hostname per installation. The deployment's first `APP_ORIGIN` stays available as the default address and as the entry point for the operator portal. Both the API and worker receive the same deployment value.

## Set up DNS and HTTPS

1. Open **Operator portal → Custom domain** at the default address and enter the hostname, for example `fund.example.org`. Carraway displays the name and value of a TXT record specific to this installation.
2. In your DNS service, publish the displayed TXT record. Keep a single TXT record at that verification name. Point the hostname directly at your reverse proxy using its A and AAAA records or a CNAME. Turn off proxying through a CDN for this record.
3. At the reverse proxy, add the hostname to the route for this installation, listen on port 443 and provision a trusted TLS certificate for the hostname. Forward the original Host header and the path `/.well-known/carraway-domain` to Carraway. The proof request expects a direct HTTPS response from Carraway.
4. In the operator portal, select **Check DNS and HTTPS**. Carraway queries the TXT record, validates TLS and checks that the proxy reaches this installation. A failed check leaves the previous primary address in place.
5. Register the displayed callback URLs with each configured SSO and mailbox provider. Confirm the registrations and select **Activate domain**. Carraway repeats the check before saving the new primary address.
6. Restart both the API and every worker with the same installation database. In Compose, restart the `carraway` and `carraway-worker` services together using the files and project name for this installation. Compare the current API address with the saved address in the operator portal.

The DNS record, proxy route, TLS certificate, provider registrations and restart are operating tasks. Carraway checks adoption using the public DNS and HTTPS routes. The checks send a random nonce to the fixed proof path and validate the installation's response. They use public, pinned addresses and require a valid certificate for the requested hostname.

## Existing links and sessions

- New invitations, password resets, reminders, company and investor portal notices, public metric requests, calendar subscriptions and Excel manifests use the primary address after restart. Previously generated links and queued mail retain the address they were issued with.
- The configured deployment origins remain available. Existing links on the default address work until they expire. Keep DNS, TLS and the proxy for that address in service. Reissue links that point at a removed custom domain.
- Browser session cookies belong to the hostname where the user signed in. Sign in again on the new address. Start new SSO and mailbox authorisations on the primary address. Finish any pending authorisations before switching addresses or start them again afterward. The application treats OAuth codes and tokens as specific to their original flow.
- The new MCP URL has its own discovery documents, issuer and resource. Update clients to use the new MCP resource and authorise again. On the retained default address the existing discovery and resource remain available, so clients can continue there. Tokens remain bound to the resource for which they were issued.
- The API and workers use the saved configuration at startup. A temporary outage of external DNS or HTTPS leaves that configuration available. Status in the operator portal reports the last check.

## Switch back

In the operator portal select **Return to the default address**, review the selected address, and confirm. Restart the API and every worker together. The former custom domain is then removed from the installation's trusted origins. Use the default URL in provider registrations, Excel and MCP again. Once the switch is verified, remove the old DNS alias and proxy route if they are no longer in use.
