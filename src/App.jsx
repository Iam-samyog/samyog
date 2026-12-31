import { useEffect, useRef, useState } from 'react';
import { Analytics } from '@vercel/analytics/react';
import { projects, skills, links } from './content';
import ContactForm from './ContactForm';
import './flight/land';

// Start fetching the 3D code straight away, not after the page has rendered
const flightCode = import('./flight/Flight');
flightCode.catch(() => {});

const STOPS = [
  { id: 'launch', label: 'Launchpad' },
  { id: 'summit', label: 'Above Everest' },
  { id: 'uta', label: 'UT Arlington' },
  { id: 'research', label: 'Research' },
  { id: 'projects', label: 'Projects' },
  { id: 'systems', label: 'Algorithms and System Design' },
  { id: 'skills', label: 'Skills' },
  { id: 'contact', label: 'Contact' },
];

export default function App() {
  const canvas = useRef(null);
  const page = useRef(null);
  const stars = useRef(null);
  const [stop, setStop] = useState(0);
  const [height, setHeight] = useState('1,350 m');
  const [flat, setFlat] = useState(false);
  const [ready, setReady] = useState(false);
  const [sound, setSound] = useState(false);
  const ship = useRef(null);

  useEffect(() => {
    let flight;
    let gone = false;
    const fail = (err) => {
      console.warn('Flight unavailable:', err);
      setFlat(true);
    };
    flightCode
      .then(({ Flight }) => {
        if (gone) return;
        flight = new Flight({
          canvas: canvas.current,
          page: page.current,
          stars: [...stars.current.children],
          onStop: setStop,
          onHeight: setHeight,
          onReady: () => setReady(true),
          onFail: fail,
        });
        ship.current = flight;
      })
      .catch(fail);
    return () => { gone = true; flight?.destroy(); };
  }, []);

  return (
    <div className={flat ? 'site is-flat' : 'site'}>
      <h1 className="name">Samyog Maharjan</h1>
      <canvas ref={canvas} className={ready ? 'space is-ready' : 'space'} aria-hidden="true" />

      <nav className="route" aria-label="Flight path">
        <ol>
          {STOPS.map((s, i) => (
            <li key={s.id}>
              <a href={`#${s.id}`} aria-current={i === stop ? 'location' : undefined}><span>{s.label}</span></a>
            </li>
          ))}
        </ol>
        <svg className="marker" viewBox="0 0 20 30" style={{ '--i': stop }} aria-hidden="true">
          <path d="M10 0c5 5 6 11 5 18l4 6-5-1-1 3H7l-1-3-5 1 4-6C4 11 5 5 10 0z" />
        </svg>
      </nav>
      <p className="height" aria-hidden="true">{height}</p>

      {ready && (
        <button className="sound" aria-pressed={sound} onClick={() => { ship.current.setSound(!sound); setSound(!sound); }}>
          Sound {sound ? 'on' : 'off'}
        </button>
      )}

      <main ref={page}>
        <section id="launch">
          <div className="stage stage--launch">
            <a className="launch" href="#summit">Launch</a>
          </div>
        </section>

        <section id="summit">
          <div className="stage">
            <div className="copy">
              <h2>You’re already above Everest.</h2>
              <p>I’m Samyog, an aspiring software engineer studying computer science at UT Arlington. Most climbs end here. Mine starts here.</p>
              <p>Four planets ahead: my work, my research, my projects and the puzzles I love.</p>
            </div>
          </div>
        </section>

        <section id="uta">
          <div className="stage stage--right">
            <div className="copy">
              <h2>UT Arlington</h2>
              <p className="world">Student Web Developer</p>
              <p>I worked on the university’s web pages, then tested them across browsers and against accessibility standards, so they work for everyone on campus.</p>
              <p className="made">HTML, CSS, CMS, WCAG 2.1</p>
            </div>
          </div>
        </section>

        <section id="research">
          <div className="stage">
            <div className="copy">
              <h2>VideoScoop</h2>
              <p className="world">Undergraduate research at IT@Lab</p>
              <p>Right now I’m an undergraduate researcher at IT@Lab, UT Arlington, working on the VideoScoop Dashboard.</p>
            </div>
          </div>
        </section>

        <section id="projects">
          <div className="stage stage--right">
            <div className="copy">
              <h2>Projects</h2>
              <p className="world">Things I’ve built, solo and in teams</p>
              <ul className="builds">
                {projects.map((p) => (
                  <li key={p.name} data-shot={p.img}>
                    <a href={p.live ?? p.code} target="_blank" rel="noreferrer">{p.name}</a>
                    {p.live && p.code && <a className="code" href={p.code} target="_blank" rel="noreferrer" aria-label={`${p.name} source code`}>Source code</a>}
                    <span>{p.what}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section id="systems">
          <div className="stage">
            <div className="copy">
              <h2>Algorithms and System Design</h2>
              <p className="world">The part I do for fun</p>
              <p>I enjoy algorithms for the moment a slow answer turns into a fast one. System design is the same puzzle, scaled up: many machines that have to agree.</p>
            </div>
          </div>
        </section>

        <section id="skills">
          <div className="stage">
            <div className="copy">
              <h2>A galaxy of tools</h2>
              <p>Each bright star is something I build with.</p>
              <ul ref={stars} className="stars">
                {skills.map((s) => <li key={s}>{s}</li>)}
              </ul>
            </div>
          </div>
        </section>

        <section id="contact">
          <div className="stage stage--right stage--contact">
            <div className="copy">
              <h2>Point of no return</h2>
              <p>Light can’t get out of here, but a message can.</p>
              <ContactForm />
              <ul className="links">
                {links.map((l) => <li key={l.name}><a href={l.url} target="_blank" rel="noreferrer">{l.name}</a></li>)}
              </ul>
            </div>
          </div>
        </section>
      </main>
      <Analytics />
    </div>
  );
}
