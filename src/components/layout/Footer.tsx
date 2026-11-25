interface FooterProps {
  contactEmail?: string;
  onNavigate: (path: string) => void;
}

export function Footer({
  contactEmail = 'support@replatecampus.edu.my',
  onNavigate,
}: FooterProps) {
  const link = (path: string, label: string) => (
    <a
      href={path}
      onClick={(e) => {
        e.preventDefault();
        onNavigate(path);
      }}
      className="text-sm text-[#78766D] hover:text-[#667653] transition-colors"
    >
      {label}
    </a>
  );

  return (
    <footer className="border-t border-[#E6E1D8] bg-white">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-8 md:grid-cols-4">
          <div className="md:col-span-2">
            <p className="font-[var(--font-display)] text-lg font-bold text-[#667653]">
              RePlate Campus
            </p>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-[#78766D]">
              Save Food. Save Money. Save Our Planet. Connecting university cafeterias and cafes with
              students to rescue surplus meals in support of UN SDG 12.
            </p>
            <p className="mt-4 text-xs text-[#78766D]">
              Campus Support: <span className="font-medium text-[#292D25]">{contactEmail}</span>
            </p>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-[#292D25]">Platform</h3>
            <ul className="mt-3 space-y-2">
              <li>{link('/browse', 'Browse Food')}</li>
              <li>{link('/how-it-works', 'How It Works')}</li>
              <li>{link('/about', 'About RePlate & SDG 12')}</li>
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-[#292D25]">Get Started</h3>
            <ul className="mt-3 space-y-2">
              <li>{link('/register/student', 'Student Registration')}</li>
              <li>{link('/register/vendor', 'Vendor Registration')}</li>
              <li>{link('/login', 'Account Login')}</li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-start justify-between gap-4 border-t border-[#E6E1D8] pt-6 text-xs text-[#78766D] sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} RePlate Campus. University Sustainability Initiative.</p>
          <p>Environmental savings are estimated from completed pickups.</p>
        </div>
      </div>
    </footer>
  );
}
