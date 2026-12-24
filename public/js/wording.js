// The page's words that differ between counted reps and timed holds.

const WORDING = {
  reps: {
    clip: '3+ reps, up to 60 seconds.',
    lengthTip: 'At least 3 reps, and no longer than 60 seconds.',
    grade: 'Grade my reps',
    tracking: 'Tracking your reps…',
    coachSends: 'Sends only your rep counts, angles and timings. Never your video.',
    coachBusy: 'Claude is reviewing your set…',
    coachDone: 'Written by Claude from your rep data. Not medical advice.',
    parts: 'Rep by rep',
  },
  hold: {
    clip: 'Hold the position for the whole clip, up to 60 seconds.',
    lengthTip: 'Get into position, hold still, and keep the clip under 60 seconds.',
    grade: 'Grade my hold',
    tracking: 'Tracking your hold…',
    coachSends: 'Sends only your hold times and form scores. Never your video.',
    coachBusy: 'Claude is reviewing your hold…',
    coachDone: 'Written by Claude from your hold data. Not medical advice.',
    parts: 'Hold by hold',
  },
};

export const wordingFor = (exercise) => WORDING[exercise.mode];
