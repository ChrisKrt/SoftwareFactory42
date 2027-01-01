import { useLayoutEffect, useRef, useState } from 'react';
import type { Workflow, WorkflowJob, WorkflowStep } from '../../server/workflows.ts';
import { api, useShared } from './api.ts';
import { t } from './i18n.ts';
import { Code } from './markdown.tsx';
import { layoutJobs } from './pipeline-layout.ts';
import { Icon } from './ui.tsx';
import { useLoad } from './use-load.ts';
import { useWorkbench } from './workbench.tsx';

const load = () => api.workflows();

const EVENTS: Record<string, { icon: string; label(): string }> = {
  push: { icon: 'repo-push', label: () => 'Push' }, pull_request: { icon: 'git-pull-request', label: () => 'Pull Request' }, schedule: { icon: 'clock', label: () => t('Zeitplan', 'Schedule') },
  workflow_dispatch: { icon: 'play', label: () => t('Von Hand gestartet', 'Started manually') }, workflow_call: { icon: 'references', label: () => t('Aus anderem Workflow', 'From another workflow') },
  workflow_run: { icon: 'type-hierarchy', label: () => t('Nach anderem Workflow', 'After another workflow') }, release: { icon: 'tag', label: () => 'Release' },
};
const eventOf = (event: string) => ({ icon: EVENTS[event]?.icon ?? 'zap', label: EVENTS[event]?.label() ?? event });
const jobIcon = (job: WorkflowJob) => (job.uses ? 'references' : job.environment ? 'rocket' : 'server-process');
const jobName = (job: WorkflowJob) => job.name ?? job.id;
/** Wie oft GitHub den Job startet. Mit include, exclude oder Ausdrücken lässt sich das nicht einfach ausrechnen. */
const copies = (job: WorkflowJob) => (job.matrix.length === 0 || job.matrix.some(({ name, values }) => name === 'include' || name === 'exclude' || values.some((value) => value.includes('${{'))) ? null : job.matrix.reduce((product, { values }) => product * values.length, 1));

function stepLabel(step: WorkflowStep): string {
  if (step.name) return step.name;
  if (step.uses) return step.uses.replace(/@.*$/, '').replace(/^actions\//, '');
  return step.run?.split('\n')[0] ?? t('Schritt', 'Step');
}

export function PipelineTree() {
  const { data, error } = useLoad(load);
  const { path } = useWorkbench();
  if (error) return <p className="error" role="alert">{error}</p>;
  if (!data) return <p className="empty">{t('Wird geladen …', 'Loading …')}</p>;
  if (!data.length) return <p className="empty">{t('Keine Workflows', 'No workflows')}</p>;
  const active = path.split('/')[1] ?? encodeURIComponent(data[0]!.file);
  return <nav className="tree" aria-label="Pipelines"><ul>{data.map((workflow) => (
    <li key={workflow.file}><a className="row" href={`#/pipelines/${encodeURIComponent(workflow.file)}`} title={workflow.file} aria-current={active === encodeURIComponent(workflow.file) ? 'page' : undefined}><Icon name={workflow.error ? 'warning' : 'type-hierarchy'} /><span className="row-text">{workflow.name}</span><span className="count">{workflow.file}</span></a></li>
  ))}</ul></nav>;
}

export function PipelinesPage({ id }: { id: string | null }) {
  const { data, error } = useLoad(load);
  const { overview } = useShared();
  if (!data) return <div className="page">{error ? <p className="error" role="alert">{error}</p> : <p className="empty">{t('Wird geladen …', 'Loading …')}</p>}</div>;
  const workflow = id ? data.find((entry) => entry.file === id) : data[0];
  if (!workflow) return <div className="page"><h1>Pipelines</h1><p className="lead">{id ? t('Diesen Workflow gibt es nicht.', 'This workflow does not exist.') : t('Im Repository liegt noch kein Workflow unter .github/workflows.', 'The repository has no workflow in .github/workflows yet.')}</p></div>;
  return (
    <div className="page wide pipeline-page">
      <div className="bar">
        <h1>{workflow.name}</h1>
        {overview && !overview.demo && <a href={`https://github.com/${overview.repository}/actions/workflows/${workflow.file}`} target="_blank" rel="noreferrer"><Icon name="github" /> {t('Läufe auf GitHub', 'Runs on GitHub')}</a>}
      </div>
      {workflow.error ? <p className="error" role="alert">{t('Der Workflow lässt sich nicht darstellen:', 'The workflow cannot be shown:')} {workflow.error === 'jobs' ? t('Er enthält keine Jobs.', 'It has no jobs.') : workflow.error}</p> : <WorkflowGraph key={workflow.file} workflow={workflow} />}
    </div>
  );
}

interface Box { left: number; right: number; middle: number }
const START = ':start';

function WorkflowGraph({ workflow }: { workflow: Workflow }) {
  const { columns, edges } = layoutJobs(workflow.jobs);
  const [selected, select] = useState(workflow.jobs[0]?.id ?? null);
  const canvas = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState<{ width: number; height: number; boxes: Map<string, Box> } | null>(null);
  const job = workflow.jobs.find((entry) => entry.id === selected);

  // Die Karten setzt der Browser. Gemessen wird nur, wo die Linien ansetzen.
  useLayoutEffect(() => {
    const host = canvas.current!;
    const measure = () => {
      const origin = host.getBoundingClientRect();
      const boxes = new Map([...host.querySelectorAll<HTMLElement>('[data-node]')].map((element) => {
        const box = element.getBoundingClientRect();
        return [element.dataset.node!, { left: box.left - origin.left, right: box.right - origin.left, middle: box.top - origin.top + box.height / 2 }];
      }));
      setDrawing({ width: origin.width, height: origin.height, boxes });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    for (const element of host.querySelectorAll('[data-node]')) observer.observe(element);
    return () => observer.disconnect();
  }, [workflow]);

  const lines = [
    ...workflow.triggers.map((_, index) => ({ from: `:trigger-${index}`, to: START, job: null })),
    ...(columns[0] ?? []).map((entry) => ({ from: START, to: entry.id, job: entry.id })),
    ...edges.map((edge) => ({ ...edge, job: edge.to })),
  ];
  const line = (from: Box, to: Box) => {
    const end = to.left - 1;
    const bend = Math.max(24, (end - from.right) / 2);
    return `M${from.right} ${from.middle}C${from.right + bend} ${from.middle} ${end - bend} ${to.middle} ${end} ${to.middle}`;
  };
  return (
    <>
      <div className="pipeline" role="group" aria-label={t(`Ablauf von ${workflow.name}`, `Flow of ${workflow.name}`)} tabIndex={0}>
        <div className="pipeline-canvas" ref={canvas}>
          {drawing && (
            <svg width={drawing.width} height={drawing.height} aria-hidden="true">
              <defs><marker id="pfeil" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M1 1 7 4 1 7" /></marker></defs>
              {lines.map(({ from, to, job: target }) => {
                const a = drawing.boxes.get(from);
                const b = drawing.boxes.get(to);
                return a && b && <path key={`${from} ${to}`} d={line(a, b)} data-active={(target !== null && target === selected) || from === selected || undefined} markerEnd={to === START ? undefined : 'url(#pfeil)'} />;
              })}
            </svg>
          )}
          <ul className="pipeline-column" aria-label={t('Auslöser', 'Triggers')}>{workflow.triggers.map(({ event, filters }, index) => {
            const { icon, label } = eventOf(event);
            return <li key={event} className="trigger" data-node={`:trigger-${index}`}><Icon name={icon} /><div><strong>{label}</strong>{filters.map((filter) => <span key={filter}>{filter}</span>)}</div></li>;
          })}</ul>
          <span className="start" data-node={START} aria-hidden="true" />
          {columns.map((column, index) => (
            <ul key={index} className="pipeline-column" aria-label={t(`Stufe ${index + 1}`, `Stage ${index + 1}`)}>{column.map((entry) => <li key={entry.id}><JobCard job={entry} selected={entry.id === selected} onSelect={() => select(entry.id)} /></li>)}</ul>
          ))}
        </div>
      </div>
      {job && <JobDetails job={job} />}
    </>
  );
}

function JobCard({ job, selected, onSelect }: { job: WorkflowJob; selected: boolean; onSelect(): void }) {
  const count = copies(job);
  return (
    <button type="button" className="job" data-node={job.id} data-matrix={job.matrix.length > 0 || undefined} aria-pressed={selected} onClick={onSelect}>
      <span className="job-head"><Icon name={jobIcon(job)} /><strong>{jobName(job)}</strong>{job.matrix.length > 0 && <span className="pill">{count === null ? 'Matrix' : `${count} ×`}</span>}</span>
      {job.needs.length > 0 && <span className="sr">{t('Nach:', 'After:')} {job.needs.join(', ')}.</span>}
      {job.condition && <span className="job-note"><Icon name="question" />{t('nur wenn', 'only if')} {job.condition}</span>}
      {job.environment && <span className="job-note"><Icon name="rocket" />{job.environment}</span>}
      {job.matrix.length > 0 ? <span className="chips">{job.matrix.flatMap(({ name, values }) => values.map((value) => <span key={`${name}-${value}`}>{value}</span>))}</span> : job.runsOn && <span className="chips"><span>{job.runsOn}</span></span>}
      <span className="job-steps">{job.uses ? <span className="job-step">{job.uses}</span> : job.steps.map((step, index) => <span key={index} className="job-step" data-optional={step.condition !== null || undefined}>{stepLabel(step)}</span>)}</span>
    </button>
  );
}

function JobDetails({ job }: { job: WorkflowJob }) {
  return (
    <section className="job-details" aria-label={t(`Schritte von ${jobName(job)}`, `Steps of ${jobName(job)}`)}>
      <h2>{jobName(job)}</h2>
      {job.needs.length > 0 && <p className="small">{t('Startet nach:', 'Starts after:')} {job.needs.join(', ')}</p>}
      {job.uses && <p>{t('Nutzt den Workflow', 'Uses the workflow')} <code>{job.uses}</code></p>}
      <ol>{job.steps.map((step, index) => (
        <li key={index}>
          <span className="step-number" aria-hidden="true">{index + 1}</span>
          <div>
            <h3>{stepLabel(step)}</h3>
            {step.condition && <p className="small">{t('Nur wenn', 'Only if')} <code>{step.condition}</code></p>}
            {step.uses && <p className="small">{t('Action', 'Action')} <code>{step.uses}</code></p>}
            {step.run && (step.name || step.run.includes('\n')) && <Code source={step.run} language="bash" />}
          </div>
        </li>
      ))}</ol>
    </section>
  );
}
