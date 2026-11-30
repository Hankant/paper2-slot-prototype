import {
  isQuestionVisible,
  type QuestionnaireBlock,
  type QuestionnaireBlockPayload,
  type QuestionnaireResponseValue,
} from '../../src/domain/questionnaire.js';

export function syntheticResponses(
  block: QuestionnaireBlock,
  text: string,
): QuestionnaireBlockPayload['responses'] {
  const answers = new Map<string, QuestionnaireResponseValue>();
  return block.questions.map((question) => {
    const visible = isQuestionVisible(question, (id) => answers.get(id));
    let value: QuestionnaireResponseValue = null;
    if (visible) {
      if (question.kind === 'single_choice')
        value = question.correctAnswer ?? question.options[0]!.value;
      else if (question.kind === 'text') value = text;
      else value = question.specialOptions?.[0]?.value ?? question.min;
    }
    answers.set(question.id, value);
    return { item_id: question.id, value, skipped: !visible, response_ms: visible ? 100 : 0 };
  });
}
