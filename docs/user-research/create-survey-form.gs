/**
 * Novva LMS — User Research Survey (FYP Phase 3, DOC-01)
 *
 * Creates the Google Form in your own Google Drive in one run.
 *
 * HOW TO USE
 *   1. Go to https://script.google.com and click "New project".
 *   2. Delete the sample code, paste this whole file, and click Save.
 *   3. Choose the function "createNovvaSurvey" in the toolbar and click Run.
 *   4. Allow the permissions Google asks for (it needs to create a Form in your Drive).
 *   5. Open View > Logs (or the Execution log). It prints two links:
 *        - the edit link (for you), and
 *        - the share link (send this one to respondents).
 *
 * The form is anonymous: it does not collect email addresses or names.
 * Respondents choose their role first and only see the questions for that role.
 */
function createNovvaSurvey() {
  var form = FormApp.create('Novva LMS — User Research Survey');
  form.setDescription(
    'We are a Final Year Project group (S26SE010) at the University of Central Punjab, ' +
    'building Novva LMS: a learning management system where teachers can draft quizzes from ' +
    'their lecture files with AI, AI suggests grades that the teacher always approves, and ' +
    'students get a chatbot that answers only from their own course material.\n\n' +
    'This survey takes about 5 minutes. It is anonymous: we do not collect your name or email. ' +
    'Your answers will only be used to shape the system\'s requirements and will be reported ' +
    'in summary form in our project document.'
  );
  form.setCollectEmail(false);
  form.setLimitOneResponsePerUser(false);
  form.setProgressBar(true);
  form.setConfirmationMessage(
    'Thank you! Your answers will help us design Novva LMS around how students and teachers actually work.'
  );

  // ---------- Section 1: role ----------
  var roleItem = form.addMultipleChoiceItem()
    .setTitle('What is your role at the university?')
    .setRequired(true);

  // ---------- Section 2: students ----------
  var studentPage = form.addPageBreakItem()
    .setTitle('Students')
    .setHelpText('Questions about how you study, get feedback and find help today.');

  form.addMultipleChoiceItem()
    .setTitle('Which year of your degree are you in?')
    .setChoiceValues(['1st year', '2nd year', '3rd year', '4th year', 'Postgraduate'])
    .setRequired(true);

  form.addCheckboxItem()
    .setTitle('Which systems do you currently use for your courses? (select all that apply)')
    .setChoiceValues(['University portal / LMS', 'Google Classroom', 'WhatsApp groups', 'Email', 'Printed handouts'])
    .showOtherOption(true)
    .setRequired(true);

  form.addMultipleChoiceItem()
    .setTitle('How long do you usually wait to receive marks and feedback on a quiz or assignment?')
    .setChoiceValues(['Same day', '1–3 days', '4–7 days', '1–2 weeks', 'More than 2 weeks', 'I often never receive feedback'])
    .setRequired(true);

  form.addCheckboxItem()
    .setTitle('When you have a question about lecture content outside class, what do you do? (select all that apply)')
    .setChoiceValues(['Ask the teacher (email / office hours)', 'Ask classmates', 'Search Google / YouTube', 'Use ChatGPT or another AI tool', 'Re-read the slides', 'Leave it unanswered'])
    .showOtherOption(true)
    .setRequired(true);

  form.addScaleItem()
    .setTitle('When you use a general AI tool (e.g. ChatGPT) for a course topic, how much do you trust that its answer matches what your teacher taught?')
    .setBounds(1, 5)
    .setLabels('Not at all', 'Completely')
    .setRequired(false);

  form.addMultipleChoiceItem()
    .setTitle('Do you know which topics in your courses you are weakest in?')
    .setChoiceValues(['Yes, clearly', 'Somewhat', 'No'])
    .setRequired(true);

  form.addGridItem()
    .setTitle('How useful would these features be to you?')
    .setRows([
      'A chatbot that answers only from my course\'s uploaded lecture material',
      'Practice quizzes generated from the lecture files',
      'A report showing my weak topics',
      'Timed online quizzes that auto-save my answers',
      'Downloading my fee challan as a PDF'
    ])
    .setColumns(['Not useful', 'Slightly useful', 'Useful', 'Very useful'])
    .setRequired(true);

  // ---------- Section 3: teachers ----------
  var teacherPage = form.addPageBreakItem()
    .setTitle('Teachers')
    .setHelpText('Questions about assessment workload and how you would use AI support.');

  form.addMultipleChoiceItem()
    .setTitle('How many course sections are you teaching this semester?')
    .setChoiceValues(['1', '2', '3', '4', '5 or more'])
    .setRequired(true);

  form.addMultipleChoiceItem()
    .setTitle('Roughly how many hours per week do you spend creating quizzes and assessments?')
    .setChoiceValues(['Less than 1 hour', '1–3 hours', '3–5 hours', '5–10 hours', 'More than 10 hours'])
    .setRequired(true);

  form.addMultipleChoiceItem()
    .setTitle('Roughly how many hours per week do you spend grading written (subjective) answers?')
    .setChoiceValues(['Less than 1 hour', '1–3 hours', '3–5 hours', '5–10 hours', 'More than 10 hours'])
    .setRequired(true);

  form.addCheckboxItem()
    .setTitle('In which formats are your lecture materials? (select all that apply)')
    .setChoiceValues(['PDF', 'PowerPoint (PPTX)', 'Word (DOCX)', 'Handwritten / scanned notes', 'Videos'])
    .showOtherOption(true)
    .setRequired(true);

  form.addMultipleChoiceItem()
    .setTitle('Would you use quiz questions drafted by AI from your own lecture files, if you could review and edit every question before publishing?')
    .setChoiceValues(['Yes', 'Maybe', 'No'])
    .setRequired(true);

  form.addMultipleChoiceItem()
    .setTitle('Would you use an AI-suggested grade with a written justification, if the final grade is always yours to approve or change?')
    .setChoiceValues(['Yes', 'Maybe', 'No'])
    .setRequired(true);

  form.addCheckboxItem()
    .setTitle('What concerns you most about AI in assessment? (select all that apply)')
    .setChoiceValues(['Accuracy of questions or grades', 'Fairness to students', 'Student data privacy', 'Losing control of final marks', 'Extra time needed to check AI output', 'No major concerns'])
    .showOtherOption(true)
    .setRequired(true);

  // ---------- Section 4: administrative staff ----------
  var adminPage = form.addPageBreakItem()
    .setTitle('Administrative staff')
    .setHelpText('Questions about account management and finance documents.');

  form.addCheckboxItem()
    .setTitle('Which tasks are part of your work? (select all that apply)')
    .setChoiceValues(['Creating student / teacher accounts', 'Enrolling students in courses', 'Issuing fee challans', 'Preparing salary slips', 'Managing course offerings and timetables'])
    .showOtherOption(true)
    .setRequired(true);

  form.addMultipleChoiceItem()
    .setTitle('How are fee challans and salary slips prepared today?')
    .setChoiceValues(['Fully manual (Word / Excel)', 'Partly automated', 'Fully automated by a system'])
    .showOtherOption(true)
    .setRequired(true);

  form.addMultipleChoiceItem()
    .setTitle('How are new accounts and login credentials given to students and teachers today?')
    .setChoiceValues(['Created manually and shared in person', 'Created manually and emailed', 'Created automatically by a system'])
    .showOtherOption(true)
    .setRequired(true);

  form.addScaleItem()
    .setTitle('How time-consuming are these tasks during peak periods (start of semester, fee deadlines)?')
    .setBounds(1, 5)
    .setLabels('Not at all', 'Extremely')
    .setRequired(true);

  // ---------- Section 5: everyone ----------
  var commonPage = form.addPageBreakItem()
    .setTitle('Final questions (everyone)');

  form.addMultipleChoiceItem()
    .setTitle('Would you feel comfortable if academic content (not your name or personal details) were processed by an AI service?')
    .setChoiceValues(['Yes', 'Only if personal data is removed first', 'No'])
    .setRequired(true);

  form.addMultipleChoiceItem()
    .setTitle('On which device would you mostly use the LMS?')
    .setChoiceValues(['Laptop / desktop', 'Mobile phone', 'Both equally'])
    .setRequired(true);

  form.addParagraphTextItem()
    .setTitle('What is the biggest problem with the current way courses, quizzes or grades are managed?')
    .setRequired(false);

  form.addParagraphTextItem()
    .setTitle('Any feature you would like to see in Novva LMS?')
    .setRequired(false);

  // ---------- Branching ----------
  roleItem.setChoices([
    roleItem.createChoice('Student', studentPage),
    roleItem.createChoice('Teacher / faculty member', teacherPage),
    roleItem.createChoice('Administrative staff (admissions, accounts, registrar)', adminPage)
  ]);
  // A page break's "go to" decides where the PREVIOUS section continues.
  teacherPage.setGoToPage(commonPage); // after the student section, skip to final questions
  adminPage.setGoToPage(commonPage);   // after the teacher section, skip to final questions
  // The admin section flows straight into the final questions.

  Logger.log('Edit the form:  ' + form.getEditUrl());
  Logger.log('Send to people: ' + form.getPublishedUrl());
}
