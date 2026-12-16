export function StudyProgress({ completed, total, label, description }) {
  const ratio = total ? completed / total : 0;
  return (
    <div
      className="study-progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={completed}
      aria-valuetext={description}
    >
      <div className="study-progress-fill" style={{ transform: `scaleX(${ratio})` }} />
    </div>
  );
}
