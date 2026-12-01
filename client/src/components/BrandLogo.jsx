import shmsLogo from "../assets/shms-logo.png";

export default function BrandLogo({ alt = "", className = "" }) {
  return <img className={className} src={shmsLogo} alt={alt} />;
}
