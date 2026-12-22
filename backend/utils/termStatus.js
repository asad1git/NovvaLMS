/**
 * "Is this term current?" — the one rule every caller (course list, calendar)
 * shares. A term counts as current if an admin marked it active, OR it simply
 * hasn't ended yet (so an upcoming term a student already registered into is
 * listed with current courses, not filed under "Past terms"). Only a term that
 * is not active AND whose endDate is behind us is "past".
 *
 * `term` must be a populated Term document/object; an unpopulated ObjectId (or
 * null) returns null — "unknown", which callers treat as current rather than
 * hiding a course.
 */
function isCurrentTerm(term, now = new Date()) {
  if (!term || term.name === undefined) return null;
  if (term.isActive) return true;
  if (!term.endDate) return true;
  return new Date(term.endDate) >= now;
}

module.exports = { isCurrentTerm };
