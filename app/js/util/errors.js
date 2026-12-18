// How a thrown thing becomes a sentence: an error's message, or the event's type, plus the file and
// line when the browser gives them.

export const desc=e=>(e&&(e.message||e.type)||String(e))+(e&&e.filename?' ('+String(e.filename).split('/').pop()+':'+e.lineno+')':'');
