# Branding for external pages

Open **Administration → Master data → Branding** with a global administrator account. The logo and accent colour apply to public metric requests and the company and investor portals for this installation.

1. Choose a PNG or JPEG up to 512 KiB and 1200 pixels per side. The server validates the image, renders it as a new PNG and discards metadata.
2. Enter a six-digit hex colour, for example `#0B6670`. Use the light and dark previews to check the logo and accent. Each theme uses the standard accent if the selected colour has insufficient contrast for that theme. Without a logo, the pages show the Carraway logo.
3. Save. Reload an open portal or metric request to see the change. To clear both settings, select **Restore defaults**.

The public `GET /api/v1/branding` and `GET /api/v1/branding/logo` routes serve the appearance of the current installation. The logo is visible to anyone visiting that installation. Use an image that may be shared publicly. Only global administrators can update or reset the appearance. The change log records the appearance update without storing the image.
