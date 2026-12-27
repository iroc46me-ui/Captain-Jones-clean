import type { ShippingDestination as Destination } from "../../lib/harbor-shipping";

export default function ShippingDestination({ destination }: { destination: Destination }) {
  return (
    <address className="not-italic break-words text-sm leading-6">
      <div>{destination.name}</div>
      <div>{destination.line1}</div>
      {destination.line2 && <div>{destination.line2}</div>}
      <div>{destination.city}, {destination.state} {destination.postalCode}</div>
      <div>{destination.country}</div>
    </address>
  );
}
