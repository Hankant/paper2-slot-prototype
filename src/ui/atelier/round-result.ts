import type { TrialFeedback } from '@contracts';

export interface ChoiceSnapshot {
  independent: string | null;
  advice: string;
  final: string;
}

/** Each displayed outcome is checked against the same actual draw, never the paid total. */
export function predictionRows(
  winner: TrialFeedback['actual_winner_machine_id'],
  choices: ChoiceSnapshot,
) {
  const row = (kind: string, label: string, machine: string) => ({
    kind,
    label,
    machine,
    hit: machine === winner,
  });
  return [
    ...(choices.independent === null ? [] : [row('initial', '你的独立初选', choices.independent)]),
    row('advice', 'AI 建议', choices.advice),
    row('final', '你的终选', choices.final),
  ];
}

export function displayPredictions(
  panel: HTMLElement,
  winner: string,
  choices: ChoiceSnapshot,
): void {
  const lines = predictionRows(winner, choices).map(({ kind, label, machine, hit }) => {
    const line = document.createElement('div');
    line.className = 'prediction-result';
    line.dataset.choice = kind;
    line.dataset.hit = String(hit);
    const source = document.createElement('span');
    source.textContent = label;
    const id = document.createElement('b');
    id.textContent = '机器 ' + machine;
    const outcome = document.createElement('span');
    outcome.className = 'hit-description';
    outcome.textContent = hit ? '命中' : '未命中';
    line.append(source, id, outcome);
    return line;
  });
  panel.replaceChildren(...lines);
}
