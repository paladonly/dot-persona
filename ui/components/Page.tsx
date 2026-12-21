import type React from 'react';

export function Header({
  title,
  sub,
  children,
}: {
  title: string;
  sub: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="pagehead">
      <div>
        <h1>{title}</h1>
        <p className="ellip">{sub}</p>
      </div>
      <div className="buttons">{children}</div>
    </div>
  );
}
export function Empty({
  icon: Icon,
  title,
  children,
}: {
  icon: import('lucide-react').LucideIcon;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="idle">
      <div className="hero">
        <Icon size={28} />
      </div>
      <h2>{title}</h2>
      <p>{children}</p>
    </div>
  );
}
