import { AppError, err, ok, type Result } from '@/contracts/errors';
import type {
  PublicQuestionDto,
  QuestionId,
  QuizAnswerPayload,
  QuizDetailDto,
} from '@/contracts/models';

function validationError(
  messageKey: string,
  safeMessage: string,
  causeCode: string,
  questionId?: QuestionId,
): Result<never> {
  return err(
    new AppError({
      code: 'VALIDATION',
      messageKey,
      safeMessage,
      retryable: false,
      causeCode,
      ...(questionId ? { details: { questionId } } : {}),
    }),
  );
}

/**
 * Validates a single question answer against its `PublicQuestionDto` schema,
 * membership allowlist, duplicate bounds, permutation completeness, and [0..1] geometry.
 * Strictly performs ZERO authoritative scoring or answer-key inspection.
 */
export function validateQuestionAnswer(
  question: PublicQuestionDto,
  answer: QuizAnswerPayload | undefined,
): Result<QuizAnswerPayload> {
  if (!answer) {
    return validationError(
      'quiz.answerMissing',
      'Bu soru için bir yanıt seçmelisiniz.',
      'missing_question_answer',
      question.id,
    );
  }

  if (answer.type !== question.type) {
    return validationError(
      'quiz.answerTypeMismatch',
      'Yanıt türü soru türüyle eşleşmiyor.',
      'answer_type_mismatch',
      question.id,
    );
  }

  switch (question.type) {
    case 'single':
    case 'boolean': {
      const payload = answer as Extract<QuizAnswerPayload, { type: 'single' | 'boolean' }>;
      if (typeof payload.selectedOptionId !== 'string' || !payload.selectedOptionId.trim()) {
        return validationError(
          'quiz.invalidOption',
          'Geçerli bir seçenek belirlemelisiniz.',
          'invalid_option_id',
          question.id,
        );
      }
      const validIds = new Set(question.options.map((opt) => opt.id));
      if (!validIds.has(payload.selectedOptionId)) {
        return validationError(
          'quiz.invalidOption',
          'Seçilen seçenek bu soruya ait değil.',
          'invalid_option_id',
          question.id,
        );
      }
      return ok(payload);
    }

    case 'multiple': {
      const payload = answer as Extract<QuizAnswerPayload, { type: 'multiple' }>;
      if (!Array.isArray(payload.selectedOptionIds)) {
        return validationError(
          'quiz.invalidMultiple',
          'Çoklu seçim yanıtı geçersiz.',
          'invalid_multiple_selection',
          question.id,
        );
      }
      const validIds = new Set(question.options.map((opt) => opt.id));
      const seen = new Set<string>();
      for (const optionId of payload.selectedOptionIds) {
        if (typeof optionId !== 'string' || !validIds.has(optionId)) {
          return validationError(
            'quiz.invalidOption',
            'Seçilen seçeneklerden biri geçersiz.',
            'invalid_option_id',
            question.id,
          );
        }
        if (seen.has(optionId)) {
          return validationError(
            'quiz.duplicateOption',
            'Aynı seçenek birden fazla kez seçilemez.',
            'invalid_multiple_selection',
            question.id,
          );
        }
        seen.add(optionId);
      }

      const minSel = Math.max(1, question.minSelections);
      const maxSel = Math.max(minSel, question.maxSelections);
      if (seen.size < minSel || seen.size > maxSel) {
        return validationError(
          'quiz.selectionBounds',
          `En az ${minSel}, en fazla ${maxSel} seçenek belirlemelisiniz.`,
          'invalid_multiple_selection_bounds',
          question.id,
        );
      }
      return ok(payload);
    }

    case 'fill': {
      const payload = answer as Extract<QuizAnswerPayload, { type: 'fill' }>;
      if (typeof payload.text !== 'string') {
        return validationError(
          'quiz.invalidFill',
          'Metin yanıtı geçersiz.',
          'invalid_fill_text',
          question.id,
        );
      }
      if (!payload.text.trim()) {
        return validationError(
          'quiz.emptyFill',
          'Boşluk alanı boş bırakılamaz.',
          'invalid_fill_text',
          question.id,
        );
      }
      if (payload.text.length > question.maxLength) {
        return validationError(
          'quiz.fillTooLong',
          `Yanıt en fazla ${question.maxLength} karakter olabilir.`,
          'fill_text_too_long',
          question.id,
        );
      }
      return ok(payload);
    }

    case 'ordering': {
      const payload = answer as Extract<QuizAnswerPayload, { type: 'ordering' }>;
      if (!Array.isArray(payload.orderedOptionIds)) {
        return validationError(
          'quiz.invalidOrdering',
          'Sıralama yanıtı geçersiz.',
          'invalid_ordering_permutation',
          question.id,
        );
      }
      const expectedIds = new Set(question.items.map((item) => item.id));
      const seen = new Set<string>();
      for (const optionId of payload.orderedOptionIds) {
        if (typeof optionId !== 'string' || !expectedIds.has(optionId) || seen.has(optionId)) {
          return validationError(
            'quiz.invalidOrdering',
            'Tüm öğeler tekrarsız biçimde sıralanmalıdır.',
            'invalid_ordering_permutation',
            question.id,
          );
        }
        seen.add(optionId);
      }
      if (seen.size !== expectedIds.size) {
        return validationError(
          'quiz.incompleteOrdering',
          'Sıralama tüm öğeleri içermelidir.',
          'invalid_ordering_permutation',
          question.id,
        );
      }
      return ok(payload);
    }

    case 'matching': {
      const payload = answer as Extract<QuizAnswerPayload, { type: 'matching' }>;
      if (!payload.pairs || typeof payload.pairs !== 'object' || Array.isArray(payload.pairs)) {
        return validationError(
          'quiz.invalidMatching',
          'Eşleştirme yanıtı geçersiz.',
          'invalid_matching_pairs',
          question.id,
        );
      }
      const promptIds = new Set(question.prompts.map((p) => p.id));
      const allowedTargets = new Set(question.targetLabels);
      const pairKeys = Object.keys(payload.pairs);

      for (const key of pairKeys) {
        if (!promptIds.has(key)) {
          return validationError(
            'quiz.invalidMatchingKey',
            'Bilinmeyen eşleştirme öğesi.',
            'invalid_matching_pairs',
            question.id,
          );
        }
      }

      for (const promptId of promptIds) {
        const chosenTarget = payload.pairs[promptId];
        if (typeof chosenTarget !== 'string' || !allowedTargets.has(chosenTarget)) {
          return validationError(
            'quiz.invalidMatchingTarget',
            'Tüm kavramları geçerli hedeflerle eşleştirin.',
            'invalid_matching_target',
            question.id,
          );
        }
      }
      return ok(payload);
    }

    case 'image': {
      const payload = answer as Extract<QuizAnswerPayload, { type: 'image' }>;
      if (!payload.selection || typeof payload.selection !== 'object') {
        return validationError(
          'quiz.invalidImageSelection',
          'Görsel üzerinde geçerli bir seçim yapın.',
          'invalid_image_selection',
          question.id,
        );
      }

      if (question.selectionMode === 'region') {
        if (payload.selection.kind !== 'region' || !payload.selection.regionId.trim()) {
          return validationError(
            'quiz.invalidImageRegion',
            'Görsel üzerinde bir bölge seçmelisiniz.',
            'invalid_image_region',
            question.id,
          );
        }
        const validRegions = new Set(question.regions.map((r) => r.regionId));
        if (!validRegions.has(payload.selection.regionId)) {
          return validationError(
            'quiz.invalidImageRegion',
            'Seçilen bölge bu soruya ait değil.',
            'invalid_image_region',
            question.id,
          );
        }
        return ok(payload);
      }

      // Point mode
      if (payload.selection.kind !== 'point') {
        return validationError(
          'quiz.invalidImagePoint',
          'Görsel üzerinde bir nokta işaretlemelisiniz.',
          'invalid_image_point',
          question.id,
        );
      }
      const { xNorm, yNorm } = payload.selection;
      if (
        !Number.isFinite(xNorm) ||
        !Number.isFinite(yNorm) ||
        xNorm < 0 ||
        xNorm > 1 ||
        yNorm < 0 ||
        yNorm > 1
      ) {
        return validationError(
          'quiz.invalidImagePointBounds',
          'Seçilen nokta koordinatları [0, 1] aralığında olmalıdır.',
          'invalid_image_point_bounds',
          question.id,
        );
      }
      return ok(payload);
    }
  }
}

/**
 * Validates the complete answers map for a quiz prior to locking `CanonicalQuizSubmission`.
 */
export function validateQuizSubmissionAnswers(
  quiz: QuizDetailDto,
  answers: Readonly<Record<QuestionId, QuizAnswerPayload>>,
): Result<Record<QuestionId, QuizAnswerPayload>> {
  if (quiz.questions.length === 0) {
    return validationError(
      'quiz.empty',
      'Bu sınavda henüz soru bulunmuyor.',
      'quiz_empty',
    );
  }

  const questionMap = new Map(quiz.questions.map((q) => [q.id, q]));
  for (const providedKey of Object.keys(answers)) {
    if (!questionMap.has(providedKey)) {
      return validationError(
        'quiz.unknownQuestion',
        'Sınava ait olmayan bir soru yanıtı gönderildi.',
        'unknown_question_id',
        providedKey,
      );
    }
  }

  const validated: Record<QuestionId, QuizAnswerPayload> = {};
  for (const question of quiz.questions) {
    const res = validateQuestionAnswer(question, answers[question.id]);
    if (!res.ok) {
      return res;
    }
    validated[question.id] = res.data;
  }

  return ok(validated);
}
