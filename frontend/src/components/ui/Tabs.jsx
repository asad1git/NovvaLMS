// Exact spec from design-system/*.html's .tabs / .tab.
export default function Tabs({ tabs, active, onChange }) {
  return (
    <div className="flex border-b-2 border-line mb-5 overflow-x-auto" role="tablist">
      {tabs.map((t) => (
        <button
          type="button"
          key={t}
          role="tab"
          aria-selected={active === t}
          onClick={() => onChange(t)}
          className={`px-[18px] py-2.5 text-[13px] font-medium whitespace-nowrap -mb-0.5 border-b-2 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-navy-light ${
            active === t
              ? "text-navy border-navy-light font-semibold"
              : "text-text-muted border-transparent hover:text-navy"
          }`}
        >
          {t}
        </button>
      ))}
    </div>
  );
}
