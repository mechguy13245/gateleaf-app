import { useId, useMemo, useRef, useState } from "react";
import { ChevronDown, CircleCheck, ExternalLink, Search } from "lucide-react";
import {
  answerScope,
  routedElsewhere,
  scopeQuestions,
  scopeStatus,
  type ScopeKey,
} from "@/lib/eligibility";
import {
  jurisdictionSource,
  missionsAbroad,
  offices,
  outsideIndia,
  regionFor,
  searchRegions,
} from "@/lib/jurisdiction";
import { sources } from "@/lib/rules";
import type { Person } from "@/lib/types";
import type { App } from "./shared";
import styles from "./FilingRoute.module.css";

const abroadLabel = "I live outside India";

function list(items: string[]) {
  return items.length < 2
    ? items.join("")
    : items.slice(0, -1).join(", ") + " or " + items.at(-1);
}

// A searchable list of every state and union territory. A native select
// can't filter on a phone, and 36 names are a long scroll.
function ResidencePicker({
  id,
  name,
  value,
  disabled,
  choose,
}: {
  id: string;
  name: string;
  value?: string;
  disabled: boolean;
  choose: (code: string) => void;
}) {
  const label =
    value === outsideIndia ? abroadLabel : (regionFor(value)?.name ?? "");
  const [query, setQuery] = useState(label);
  // Show a choice made elsewhere (such as "Same as …") without remounting,
  // which would drop keyboard focus.
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    setQuery(label);
  }
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  // While the field still shows the saved choice, offer everything again.
  const options = useMemo(() => {
    const typed = query === label ? "" : query;
    const regions = searchRegions(typed).map((r) => ({
      code: r.code,
      label: r.name,
      kind: r.kind as string,
    }));
    const abroad =
      !typed || /outside|abroad|another country|not in india/i.test(typed)
        ? [{ code: outsideIndia, label: abroadLabel, kind: "" }]
        : [];
    return [...regions, ...abroad];
  }, [query, label]);
  const index = Math.min(active, options.length - 1);
  const current = options[index];
  function pick(code: string) {
    setOpen(false);
    setQuery(code === outsideIndia ? abroadLabel : regionFor(code)!.name);
    if (code !== value) choose(code);
  }
  function move(to: number) {
    setActive(to);
    const option = options[to];
    if (option)
      requestAnimationFrame(() =>
        document
          .getElementById(listId + option.code)
          ?.scrollIntoView({ block: "nearest" }),
      );
  }
  return (
    <div className={styles.picker}>
      <label htmlFor={id}>
        Which state or union territory does {name} live in?
      </label>
      <div className={styles.field}>
        <Search aria-hidden />
        <input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            open && current ? listId + current.code : undefined
          }
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          placeholder="Search your state"
          value={query}
          onFocus={(e) => {
            e.currentTarget.select();
            setOpen(true);
          }}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onBlur={() => {
            setOpen(false);
            setQuery(label);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (!open) return setOpen(true);
              if (!options.length) return;
              const step = e.key === "ArrowDown" ? 1 : -1;
              move((index + step + options.length) % options.length);
            } else if (e.key === "Enter" && open) {
              e.preventDefault();
              if (current) pick(current.code);
            } else if (e.key === "Escape" && open) {
              // Close the list, not a surrounding dialog.
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
              setQuery(label);
            } else if (e.key === "Home" && open) {
              move(0);
            } else if (e.key === "End" && open) {
              move(options.length - 1);
            }
          }}
        />
        <ChevronDown aria-hidden className={styles.chevron} />
      </div>
      {open && (
        <ul
          className={styles.options}
          id={listId}
          role="listbox"
          aria-label="States and union territories"
        >
          {options.map((option, i) => (
            <li
              key={option.code}
              id={listId + option.code}
              role="option"
              aria-selected={i === index}
              data-chosen={option.code === value || undefined}
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => i !== index && setActive(i)}
              onClick={() => pick(option.code)}
            >
              <span>{option.label}</span>
              {option.kind && <small>{option.kind}</small>}
            </li>
          ))}
          {!options.length && (
            <li className={styles.none} role="presentation">
              No match. Try the full name of your state.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

function StillHere({ app, name }: { app: App; name: string }) {
  return (
    <div className={styles.still}>
      <p>
        Gateleaf can still help {name} plan the trip, build a day-by-day
        schedule and check travel dates and hotel nights.
      </p>
      <div className="row wrap">
        <button
          type="button"
          className="border-btn compact"
          onClick={() => app.go("Plan")}
        >
          Plan the trip
        </button>
        <button
          type="button"
          className="border-btn compact"
          onClick={() => app.go("Schedule")}
        >
          Open schedule
        </button>
        <button
          type="button"
          className="border-btn compact"
          onClick={() => app.go("Checks")}
        >
          Check dates
        </button>
      </div>
    </div>
  );
}

function StudentLists() {
  return (
    <details className="subtle">
      <summary>Student or graduate? Compare the two lists</summary>
      <div className="stack small">
        <p>
          <strong>Standard tourism.</strong> This app uses the{" "}
          <a href={sources.checklist} target="_blank" rel="noreferrer">
            Delhi tourism checklist
          </a>
          . If it fits your situation, answer the questions and select the
          student option if applicable.
        </p>
        <p>
          <strong>Indian university students and graduates.</strong> VFS lists a{" "}
          <a href={sources.guidance} target="_blank" rel="noreferrer">
            separate category
          </a>
          . Check the{" "}
          <a
            href={sources.universityRequirements}
            target="_blank"
            rel="noreferrer"
          >
            university requirements
          </a>
          . If you apply through that route, use its{" "}
          <a href={sources.students} target="_blank" rel="noreferrer">
            official student checklist
          </a>{" "}
          instead of this one.
        </p>
      </div>
    </details>
  );
}

function Question({
  id,
  ask,
  hint,
  value,
  disabled,
  choose,
}: {
  id: ScopeKey;
  ask: string;
  hint: string;
  value?: boolean;
  disabled: boolean;
  choose: (value: boolean) => void;
}) {
  const label = "scope-question-" + id;
  return (
    <div className={styles.question}>
      <div id={label} className={styles.ask}>
        <strong>{ask}</strong>
        <small>{hint}</small>
      </div>
      <div className={styles.choices} role="group" aria-labelledby={label}>
        <button
          id={"scope-" + id}
          type="button"
          className="pill"
          disabled={disabled}
          aria-pressed={value === true}
          onClick={() => choose(true)}
        >
          Yes
        </button>
        <button
          type="button"
          className="pill"
          disabled={disabled}
          aria-pressed={value === false}
          onClick={() => choose(false)}
        >
          No
        </button>
      </div>
    </div>
  );
}

// Where the traveler lives decides their visa office. Gateleaf shows its
// checklist only for the office whose list it follows (VFS New Delhi), after
// five yes/no questions. Everyone else gets their own office's links.
export function FilingRoute({
  app,
  person,
  patch,
}: {
  app: App;
  person: Person;
  patch: (change: Partial<Person>) => Promise<boolean>;
}) {
  const { trip, busy } = app;
  const status = scopeStatus(trip, person);
  const settled = status.kind === "legacy" || status.kind === "supported";
  const [editing, setEditing] = useState(false);
  // Answering the last question collapses the questions. Move focus to the
  // result so keyboard and screen-reader users don't lose their place.
  const focusResult = useRef(false);
  const sameAs = trip.people.find(
    (p) => p.id !== person.id && regionFor(p.residence),
  );
  async function answer(
    change: Pick<Partial<Person>, "residence" | "eligibility">,
  ) {
    const update = answerScope(trip, person, change);
    const arriving = !!update.scopeConfirmed && !settled;
    focusResult.current = arriving;
    const saved = await patch(update);
    if (!saved) focusResult.current = false;
    else if (arriving) setEditing(false);
  }
  if (settled && !editing) {
    const region = status.kind === "supported" ? status.region : undefined;
    return (
      <>
        <div
          className={styles.summary}
          tabIndex={-1}
          id="traveler-route"
          ref={(element) => {
            if (element && focusResult.current) {
              focusResult.current = false;
              // Safari doesn't scroll to an element focused mid-commit.
              element.focus({ preventScroll: true });
              element.scrollIntoView({ block: "center" });
            }
          }}
        >
          <CircleCheck aria-hidden />
          <div className="grow">
            <strong>Applying through VFS New Delhi</strong>
            <small>
              {region
                ? region.name +
                  " · Holiday · Paying for themselves · No guarantor"
                : "You confirmed the New Delhi tourism route earlier."}
            </small>
          </div>
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => setEditing(true)}
          >
            Change answers
          </button>
        </div>
        <StudentLists />
      </>
    );
  }
  const region =
    status.kind === "questions" ||
    status.kind === "outside" ||
    status.kind === "supported"
      ? status.region
      : undefined;
  const delhi = offices["new-delhi"];
  return (
    <section className={styles.route} aria-labelledby={"route-" + person.id}>
      <div>
        <h3 id={"route-" + person.id}>Where will {person.name} apply?</h3>
        <p className={styles.lede}>
          Your Japan visa office depends on the state you live in now.
        </p>
      </div>
      {sameAs && !person.residence && (
        <button
          type="button"
          className={"pill " + styles.same}
          disabled={busy}
          onClick={async () => {
            await answer({ residence: sameAs.residence });
            // The button disappears once used; continue at the next answer.
            requestAnimationFrame(() =>
              (
                document.getElementById("scope-passport") ??
                document.getElementById("scope-links")
              )?.focus(),
            );
          }}
        >
          Same as {sameAs.name} · {regionFor(sameAs.residence)!.name}
        </button>
      )}
      <ResidencePicker
        key={person.id}
        id="traveler-scope"
        name={person.name}
        value={person.residence}
        disabled={busy}
        choose={(residence) => void answer({ residence })}
      />
      <p className="fine">
        If your passport was issued in another state, some VFS centres ask for
        proof of your current address.
      </p>
      {status.kind === "elsewhere" && (
        <div className={styles.exit} id="scope-links" tabIndex={-1}>
          <strong>
            {person.name} applies through the {status.office.mission}
          </strong>
          <p>
            Applications from {status.region.name} go to a VFS Global centre for{" "}
            {status.office.city}
            {status.office.centres.length > 1
              ? ": " + list(status.office.centres)
              : ""}
            . Gateleaf’s checklist follows the New Delhi list, and{" "}
            {status.office.city}’s can differ, so we won’t show it for{" "}
            {person.name}.
          </p>
          <div className={styles.links}>
            <a href={status.office.missionUrl} target="_blank" rel="noreferrer">
              {status.office.city} consulate visa page <ExternalLink />
            </a>
            <a href={status.office.vfsUrl} target="_blank" rel="noreferrer">
              VFS {status.office.city} documents <ExternalLink />
            </a>
          </div>
          <StillHere app={app} name={person.name} />
        </div>
      )}
      {status.kind === "abroad" && (
        <div className={styles.exit} id="scope-links" tabIndex={-1}>
          <strong>Gateleaf’s checklist is for people who live in India</strong>
          <p>
            If {person.name} lives in another country, apply at the Japanese
            embassy or consulate there.
          </p>
          <div className={styles.links}>
            <a href={missionsAbroad} target="_blank" rel="noreferrer">
              Find a Japanese embassy or consulate <ExternalLink />
            </a>
          </div>
          <StillHere app={app} name={person.name} />
        </div>
      )}
      {status.kind === "check" && (
        <div className={styles.exit} id="scope-links" tabIndex={-1}>
          <strong>Check which office handles {status.region.name}</strong>
          <p>
            We couldn’t confirm this on the official pages. The Embassy lists
            every office’s area in one notice.
          </p>
          <div className={styles.links}>
            <a href={jurisdictionSource} target="_blank" rel="noreferrer">
              Official list of offices <ExternalLink />
            </a>
          </div>
          <StillHere app={app} name={person.name} />
        </div>
      )}
      {region && (
        <>
          <p className={styles.office}>
            <CircleCheck aria-hidden />
            <span>
              {region.name} is covered by the {delhi.mission}. VFS Global
              accepts its applications in {list(delhi.centres)}.
            </span>
          </p>
          <fieldset className={styles.questions}>
            <legend>A few quick questions about {person.name}</legend>
            {scopeQuestions.map((q) => (
              <Question
                key={q.key}
                id={q.key}
                ask={q.ask(person.name)}
                hint={q.hint}
                value={person.eligibility?.[q.key]}
                disabled={busy}
                choose={(value) =>
                  void answer({
                    eligibility: { ...person.eligibility, [q.key]: value },
                  })
                }
              />
            ))}
          </fieldset>
          {status.kind === "outside" && (
            <div className={styles.exit} id="scope-links" tabIndex={-1}>
              <strong>
                This checklist doesn’t fit {person.name}’s application
              </strong>
              <ul>
                {status.keys.map((key) => (
                  <li key={key}>
                    {scopeQuestions.find((q) => q.key === key)!.outside}
                  </li>
                ))}
              </ul>
              <div className={styles.links}>
                <a href={delhi.vfsUrl} target="_blank" rel="noreferrer">
                  VFS New Delhi visa types <ExternalLink />
                </a>
              </div>
              <StillHere app={app} name={person.name} />
            </div>
          )}
          <StudentLists />
        </>
      )}
      {editing && settled && (
        <button
          type="button"
          className="border-btn compact"
          onClick={() => {
            focusResult.current = true;
            setEditing(false);
          }}
        >
          Done
        </button>
      )}
      {routedElsewhere(status) && (
        <p className="fine">
          Gateleaf never decides who can apply. VFS and the Embassy of Japan
          have the final word.
        </p>
      )}
    </section>
  );
}
