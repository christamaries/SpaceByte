/*
===========================================================
 SPACEBYTE - AGENCY LOGO
 File: frontend/src/components/AgencyLogo.jsx

 HOW TO ADD LOGOS:
 Put each logo file in  frontend/src/assets/agencies/
 named after the agency id (lowercase), for example:

   nasa.png   esa.svg   jaxa.png   roscosmos.png   csa.png

 .png, .svg, .jpg, .jpeg, and .webp all work. Vite finds
 the files automatically; no code changes are needed.
 An agency without a logo file shows its first letter.
===========================================================
*/

// Load every image in src/assets/agencies/ at build time.
// Keys look like "../assets/agencies/nasa.png".
const LOGO_FILES = import.meta.glob(
  "../assets/agencies/*.{png,svg,jpg,jpeg,webp}",
  { eager: true, import: "default" }
);

// Map "nasa" -> image URL.
const LOGOS = Object.fromEntries(
  Object.entries(LOGO_FILES).map(([path, url]) => [
    path.split("/").pop().replace(/\.[^.]+$/, "").toLowerCase(),
    url,
  ])
);

export function getAgencyLogo(agency) {
  return agency ? LOGOS[String(agency.id).toLowerCase()] || null : null;
}

// Logo image if one exists, otherwise the agency's first letter.
export default function AgencyLogo({ agency }) {
  const logo = getAgencyLogo(agency);

  if (logo) {
    return (
      <img
        className="sb-agency-logo"
        src={logo}
        alt=""
        draggable="false"
      />
    );
  }

  return agency?.name?.slice(0, 1) || "";
}
