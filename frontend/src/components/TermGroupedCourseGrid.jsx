import { useState } from "react";
import { IconChevronDown, IconChevronRight, IconHistory } from "@tabler/icons-react";

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4";

/**
 * Course grid split by term: current-term courses first, past-term courses
 * (isCurrentTerm === false, from GET /api/courses) tucked under a collapsed
 * "Past terms" section, grouped by term name. A course with an unknown term
 * status is treated as current so nothing is ever hidden by accident.
 * `renderCard(course)` renders one card — each page keeps its own card.
 */
export default function TermGroupedCourseGrid({ courses, renderCard }) {
  const [showPast, setShowPast] = useState(false);

  const current = courses.filter((c) => c.isCurrentTerm !== false);
  const past = courses.filter((c) => c.isCurrentTerm === false);

  const pastByTerm = past.reduce((groups, c) => {
    const key = c.termName || "Earlier term";
    (groups[key] ||= []).push(c);
    return groups;
  }, {});

  return (
    <div className="space-y-5">
      {current.length > 0 ? (
        <div className={GRID}>{current.map(renderCard)}</div>
      ) : (
        <p className="text-xs text-text-muted">No courses in the current term.</p>
      )}

      {past.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setShowPast((v) => !v)}
            aria-expanded={showPast}
            className="flex items-center gap-1.5 text-[13px] font-semibold text-text-muted hover:text-navy transition-colors duration-150"
          >
            {showPast ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
            <IconHistory size={15} />
            Past terms ({past.length})
          </button>
          {showPast && (
            <div className="mt-3 space-y-4">
              {Object.entries(pastByTerm).map(([termName, list]) => (
                <div key={termName}>
                  <h3 className="text-[11px] font-bold uppercase tracking-wide text-text-muted mb-2">{termName}</h3>
                  <div className={`${GRID} opacity-90`}>{list.map(renderCard)}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
