// Original practice material mapped to the published hiring tracks.
const papers = [
  {
    slug: 'tcs', track: 'TCS NQT IT practice', duration: 30,
    source: 'https://www.tcs.com/careers/india/tcs-all-india-nqt-hiring',
    task: ['Longest balanced shift', 'Given a list of 0s and 1s, find the longest contiguous segment with equally many 0s and 1s. Target O(n) time.', '[0,1,0,0,1,1,0] → 6. [] → 0. [1,1] → 0.'],
    sections: {
      'Foundation – Numerical Ability': [
        ['An article marked ₹2,400 is discounted by 15%. What is the new price?', '₹2,040', '₹2,160', '₹2,280', '₹2,760', 'Pay 85% of ₹2,400, which is ₹2,040.'],
        ['Two machines finish a job separately in 12 and 18 hours. How long together?', '7.2 hours', '6 hours', '9 hours', '15 hours', 'The combined rate is 1/12 + 1/18 = 5/36 jobs per hour. Invert it to get 7.2.'],
        ['The mean of five numbers is 28. One number, 16, is removed. What is the new mean?', '31', '25', '27', '32', 'The old total is 140. After subtracting 16, divide 124 by four.'],
      ],
      'Foundation – Verbal Ability': [
        ['Which sentence uses subject–verb agreement correctly?', 'Neither of the files is missing.', 'Neither of the files are missing.', 'Neither of the files were missing now.', 'Neither of the files have gone missing.', 'In formal agreement neither is singular here, so it takes is.'],
        ['Which phrase best completes the sentence? The update was postponed ___ the final check failed.', 'because', 'although', 'unless', 'whereas', 'Because introduces the cause of the postponement.'],
        ['Which sentence keeps the meaning of “Only Priya approved the change”?', 'Priya was the sole person who approved it.', 'Priya approved only that one change.', 'Everyone except Priya approved it.', 'Priya could approve it only later.', 'Only modifies Priya, restricting who approved the change.'],
      ],
      'Foundation – Reasoning Ability': [
        ['All interns attend orientation. Some coders are interns. What must follow?', 'Some coders attend orientation.', 'All coders attend orientation.', 'Only interns attend orientation.', 'No coders attend orientation.', 'The coders who are interns inherit the orientation requirement.'],
        ['Ravi is 9th from the front and 14th from the back. How many people are in the line?', '22', '21', '23', '24', 'Add 9 and 14, then subtract one because Ravi is counted twice.'],
        ['What comes next in 3, 8, 15, 24, 35?', '48', '44', '46', '50', 'Successive differences are 5, 7, 9 and 11. Add 13 to 35.'],
      ],
      'Advanced Quantitative and Reasoning': [
        ['A bag holds four blue and three white balls. Two are drawn without replacement. What is the probability both are blue?', '2/7', '4/7', '1/3', '16/49', 'Multiply 4/7 by 3/6 to account for the first draw being removed.'],
        ['A and B travel equal distances at 30 and 60 km/h. What is their combined distance divided by their combined travel time?', '40 km/h', '45 km/h', '35 km/h', '50 km/h', 'For distance d each, total time is d/30 + d/60 = d/20. Divide 2d by that time.'],
        ['P must finish before Q. R must finish immediately after Q. If S is first, what is the only complete order?', 'S, P, Q, R', 'S, Q, R, P', 'S, P, R, Q', 'S, R, P, Q', 'S occupies slot one. The P-before-Q rule and the adjacent Q,R pair fix the other three slots.'],
      ],
      'Advanced Coding Reasoning': [
        ['For the balanced-shift task, what should the running sum add for an input 0?', '−1', '0', '1', 'The current index', 'Treating 0 as −1 and 1 as +1 makes a balanced segment correspond to a zero change in the running sum.'],
        ['Which index should be stored for each prefix sum to maximise the length of a balanced segment?', 'The first index where it appears', 'The last index where it appears', 'The index with the largest value', 'The count of occurrences only', 'For a fixed end index, the earliest equal prefix sum gives the longest zero-sum segment.'],
      ],
    },
  },
  {
    slug: 'infosys', track: 'HackWithInfy algorithmic coding practice', duration: 35,
    source: 'https://www.infosys.com/careers/hackwithinfy.html',
    task: ['Minimum cost route', 'Given a grid of nonnegative costs, move only right or down from the upper left to the lower right. Return the minimum total including both endpoint cells. Handle a single row and a single column.', '[[1,4,2],[2,1,5]] → 9. [[7]] → 7. [[2,0,3]] → 5.'],
    sections: {
      'Algorithm Design': [
        ['What recurrence solves the grid task for an interior cell?', 'cost + min(best above, best left)', 'cost + max(best above, best left)', 'min(cost above, cost left)', 'cost × min(best above, best left)', 'Every allowed arrival is from above or left. Add the cell cost to the cheaper complete path.'],
        ['What is the auxiliary space of a row-by-row implementation retaining only the current best value for each column?', 'O(columns)', 'O(rows × columns)', 'O(rows + columns)', 'O(1)', 'A column entry stores the previous row before update and the current row after update.'],
        ['For a shortest path in an unweighted graph, which traversal discovers minimum edge counts?', 'Breadth-first search', 'Depth-first search', 'In-order traversal', 'Selection sort', 'Breadth-first search explores distance one before distance two and so on.'],
        ['Which method finds connected components when undirected edges are added one at a time?', 'Disjoint-set union', 'Binary search over vertex labels', 'Heap sort over vertex labels', 'A single scalar counter', 'Union connects the sets at each edge. Find determines whether vertices are already in one component.'],
      ],
      'Implementation and Test Cases': [
        ['What is the correct minimum cost for [[2, 5], [1, 3]] under the route rules?', '6', '5', '7', '10', 'The two path totals are 2+5+3 and 2+1+3. The smaller total is six.'],
        ['To find the first occurrence of a key in a sorted array with duplicates, what should binary search do when it finds the key?', 'Save the index and keep searching left', 'Return immediately', 'Discard the left interval', 'Search both intervals to the end', 'The saved index is valid, but an earlier occurrence can be to its left.'],
        ['Which input specifically exercises the grid solution’s initialization for movement only to the right?', '[[5, 0, 2]]', '[[2],[0],[5]]', '[[5]]', '[[2,1],[1,3]]', 'There is one row and several columns, so each step uses only the previous column.'],
        ['An algorithm nests a scan of n items inside another scan of n items. Both run fully. What is its time complexity?', 'O(n²)', 'O(n log n)', 'O(n)', 'O(log n)', 'The inner scan runs n times for each of n outer iterations.'],
      ],
    },
  },
  {
    slug: 'wipro', track: 'Wipro Elite graduate engineering practice', duration: 22,
    source: 'https://careers.wipro.com/content/Early-Careers/?locale=en_in',
    task: ['First unique badge', 'Return the first badge ID appearing exactly once. Return NONE if all IDs repeat. Preserve arrival order.', '[7,3,7,2,3] → 2. [4,4] → NONE. [] → NONE.'],
    sections: {
      'Graduate Aptitude and English': [
        ['A monthly stipend increases from ₹20,000 to ₹23,000. What is the increase as a percentage of the old amount?', '15%', '13%', '20%', '23%', 'The increase is ₹3,000. Divide by the original ₹20,000.'],
        ['Three departments receive equipment in the ratio 2:3:5. If 80 items arrive, how many go to the middle department?', '24', '16', '32', '40', 'The middle department gets 3/10 of 80.'],
        ['Choose the clearest workplace update.', 'The patch passed staging tests. Production rollout begins at 4 p.m.', 'The patch is fine and something starts later.', 'Production is staging the test at some point.', 'We pass and roll the thing today.', 'The first message identifies the completed check and the next step with its time.'],
        ['A security policy states that every approved device is registered. A device is unregistered. What follows?', 'It is not approved.', 'It is approved.', 'It must be lost.', 'It is the only unregistered device.', 'Registration is required for approval, so absence of registration rules it out.'],
      ],
      'Engineering Fundamentals': [
        ['Which collection is most useful for counting occurrences of badge IDs?', 'A hash map from ID to count', 'A stack of indexes only', 'A boolean without an ID', 'A sorted list of positions without IDs', 'A hash map stores a separate count for each badge ID.'],
        ['After counting badge IDs, what preserves the requirement to return the first unique one?', 'Scan the original sequence from its start', 'Choose the smallest ID whose count is one', 'Choose the final ID whose count is one', 'Return the most frequent ID', 'The first unique ID is defined by arrival order, which the original sequence retains.'],
        ['A derived class overrides a method. A base reference points to a derived object in Java. Which implementation runs for a normal virtual call?', 'The derived implementation', 'The base implementation always', 'Both implementations automatically', 'Neither implementation', 'Instance method overriding uses dynamic dispatch based on the actual object.'],
      ],
    },
  },
  {
    slug: 'hcltech', track: 'HCLTech AMP cognitive, coding and communication practice', duration: 25,
    source: 'https://www.hcltech.com/careers/campus-hiring',
    task: ['Merge maintenance windows', 'Merge overlapping closed time intervals. Sort the output by start time. Treat touching intervals as overlapping.', '[[1,4],[4,6],[9,10]] → [[1,6],[9,10]]. [] → [].'],
    oral: 'Read aloud: “The update completed successfully, and monitoring has started.” Then give a 45-second update describing a delay, its impact and the next step.',
    sections: {
      'Cognitive Reasoning': [
        ['A sprint has 32 tasks. The team completes five-eighths. How many remain?', '12', '15', '20', '24', 'Three-eighths remain. Three-eighths of 32 is 12.'],
        ['The next pair in AZ, CX, EV is what?', 'GT', 'GS', 'HU', 'FT', 'The first letter advances two positions and the second moves backward two.'],
        ['An alert requires action when both conditions are true. A is true and B is false. What occurs?', 'No action is triggered.', 'Action is triggered.', 'B changes to true.', 'A changes to false.', 'A logical AND requires both operands to be true.'],
      ],
      'Coding': [
        ['What is the first useful step in merging unordered maintenance windows?', 'Sort the intervals by start time', 'Sort by duration only', 'Delete the longest interval', 'Group by the last digit of the start time', 'Sorting allows a single forward pass to check overlap with the most recent merged interval.'],
        ['After sorting, the current merged interval is [2, 8] and the next is [4, 6]. What replaces the current interval?', '[2, 8]', '[2, 6]', '[4, 8]', '[4, 6]', 'The new interval is contained within the current one, so neither endpoint changes.'],
        ['What is the usual time complexity of sort-and-scan interval merging?', 'O(n log n)', 'O(n²)', 'O(log n)', 'O(1)', 'Comparison sorting costs O(n log n), which dominates the O(n) merge scan.'],
      ],
      'Communication': [
        ['Which response confirms a customer’s request before work starts?', 'You need the report by 2 p.m. with April figures only. Is that correct?', 'I will send something later.', 'April is unnecessary.', 'You should ask someone else.', 'Restating deadline and scope gives the customer a chance to correct either detail.'],
        ['Choose the sentence with consistent past tense.', 'The service failed and the team restarted it.', 'The service fails and the team restarted it yesterday.', 'The service failed and the team restarts it yesterday.', 'The service fail and the team restart it yesterday.', 'Both completed actions are expressed in the simple past.'],
      ],
    },
  },
  {
    slug: 'tech-mahindra', track: 'Tech Mahindra graduate software and service scenarios', duration: 20,
    source: 'https://recruitprox.techmahindra.com/AboutUs/CandidateManual',
    task: ['Consecutive failures', 'Given status codes for successive service checks, return the earliest zero-based index of the start of three consecutive 500-series codes, or −1 if no such run exists.', '[200,503,500,599,200] → 1. [500,200,500] → −1.'],
    sections: {
      'Troubleshooting and Code Tracing': [
        ['Failures are 500 through 599 inclusive. Which condition detects them?', '500 <= code and code <= 599', '500 < code and code < 599', 'code >= 500 or code <= 599', 'code == 500 only', 'Both inclusive bounds must hold. The OR condition would accept values outside the range.'],
        ['While scanning for consecutive failures, when should the current run length reset to zero?', 'When a nonfailure is encountered', 'After every failure', 'Only when the list ends', 'Every time the index is odd', 'A nonfailure breaks adjacency. Retaining the previous run length would count separate failures as consecutive.'],
        ['Which input tests the upper inclusive boundary of failure codes?', '599', '200', '499', '501', '599 is the highest code accepted by the stated rule.'],
        ['A service works locally but fails after deployment. Which first check best isolates environment differences?', 'Compare configuration and runtime versions', 'Rename the controller', 'Replace every test', 'Increase the number of users', 'Configuration and runtime differences can explain why the same code behaves differently across environments.'],
      ],
      'Data and Customer Communication': [
        ['A dashboard reports 18 failures in one region and 12 in another. What is the first region’s share of total failures?', '60%', '40%', '50%', '66.7%', 'The total is 30. The first region contributes 18/30 = 60%.'],
        ['Which SQL clause filters groups after COUNT(*) is calculated?', 'HAVING', 'WHERE', 'ORDER BY', 'LIMIT', 'HAVING evaluates conditions on grouped results. WHERE filters rows before grouping.'],
        ['What should a useful incident update include?', 'Affected service, confirmed impact and the next update time', 'A promise that it cannot recur', 'Speculation about who caused it', 'Only a ticket number', 'These details tell the recipient what is affected, what is known and when to expect more information.'],
      ],
    },
  },
  {
    slug: 'cognizant', track: 'Cognizant GenC communication, aptitude and technical practice', duration: 25,
    source: 'https://careers.cognizant.com/india-en/pathways-to-cognizant/genc-program',
    task: ['Consolidate order rows', 'Each record has a customer ID and an integer amount. Return totals per customer sorted by ID. Accept negative amounts for refunds.', '[(B,10),(A,4),(B,-3)] → [(A,4),(B,7)]. [] → [].'],
    oral: 'Summarise the following in 30–45 seconds: “An order report counted refunds as sales. The team fixed the calculation, checked last week’s totals and will update the dashboard after approval.”',
    sections: {
      'Communication': [
        ['Which email opening sets a clear purpose?', 'I’m writing to confirm the data fields needed for Friday’s report.', 'This message is about various things.', 'Please see whatever is below.', 'The report and stuff are happening.', 'It gives a concrete action, subject and deadline context.'],
        ['What is a neutral way to report an uncertain cause?', 'We are checking whether the late data import caused the delay.', 'The data team definitely caused it.', 'No one knows anything.', 'The delay has no possible cause.', 'The sentence distinguishes the ongoing check from a confirmed finding.'],
        ['Choose the correctly punctuated sentence.', 'After the import finished, we checked the totals.', 'After the import, finished we checked the totals.', 'After the import finished we, checked the totals.', 'After, the import finished we checked the totals.', 'The comma belongs after the introductory dependent clause.'],
      ],
      'Aptitude': [
        ['A queue handles 72 cases in 3 hours at a constant rate. How many cases in 5 hours?', '120', '108', '144', '180', 'The rate is 24 cases per hour. Multiply by five.'],
        ['Two of every nine orders are delayed. How many delays are expected among 117 orders at the same rate?', '26', '18', '24', '30', 'Multiply 117 by 2/9, giving 26.'],
        ['A sequence alternates adding 8 and subtracting 3. After 10, 18, 15, 23, what comes next?', '20', '26', '28', '31', 'The last operation was +8, so subtract 3 from 23.'],
      ],
      'Technical Assessment': [
        ['Which SQL expression calculates the order total per customer?', 'SELECT customer_id, SUM(amount) FROM orders GROUP BY customer_id', 'SELECT customer_id, COUNT(amount) FROM orders GROUP BY customer_id', 'SELECT SUM(amount) FROM orders', 'SELECT DISTINCT customer_id FROM orders', 'Grouping by customer creates one result per customer. SUM adds the signed amounts within each group.'],
        ['Why should the programming task keep negative amounts in each total?', 'They represent refunds that reduce the net total.', 'Negative amounts always indicate duplicates.', 'They must be converted to absolute values.', 'They do not affect integer addition.', 'Net totals combine sales and refunds. Ignoring or flipping refunds would overstate totals.'],
        ['Which test proves that the output is sorted by ID regardless of input order?', '[(B,1),(A,2)] → [(A,2),(B,1)]', '[(A,1),(B,2)] → [(A,1),(B,2)]', '[(A,1)] → [(A,1)]', '[] → []', 'The input IDs are reversed, so a solution preserving insertion order would fail the test.'],
      ],
    },
  },
];

export function buildSoftwareInterviewFreePapers() {
  const solutionOutlines = {
    tcs: 'Start with prefix sum 0 at index −1. Add −1 for 0 and +1 for 1. When a sum repeats, subtract its earliest index from the current index and update the maximum. Store each new sum once. Time O(n), space O(n).',
    infosys: 'Start dp[0] at the first cell cost and let other entries begin at infinity. Scan by row. Add each cost to the minimum of the value above and the updated value to the left. The final entry is the answer. Time O(rows × columns), space O(columns).',
    wipro: 'Count each ID in a map, then scan the original input again. Return the first ID with count one, or NONE if the scan ends. Time O(n) on average, space O(n).',
    hcltech: 'Sort by start time. Append the first interval. For each next interval, extend the last end to the larger of both ends when its start is at or before that end. Otherwise append it. Time O(n log n), with O(n) output space.',
    'tech-mahindra': 'Scan left to right, counting successive codes in the inclusive range 500–599. Reset to zero on any other code. Return index − 2 the first time the run reaches three, or −1 at the end. Time O(n), extra space O(1).',
    cognizant: 'Accumulate signed amounts by customer ID in a map. Sort the distinct IDs and emit each with its total. For n rows and k distinct IDs, time O(n + k log k) on average and space O(k).',
  };
  return papers.map(({slug, duration, track, source, task, oral, sections}) => ({
    id: `software-interview-${slug}-01`, duration, track, source, task, oral,
    solutionOutline: solutionOutlines[slug],
    questions: Object.entries(sections).flatMap(([sectionHeading, questions]) =>
      questions.map(([question, correct, ...rest], index) => {
        const [wrong1, wrong2, wrong3, explanation] = rest;
        const original = [correct, wrong1, wrong2, wrong3];
        const shift = (index + question.length) % 4;
        return {
          question, sectionHeading, options: original.slice(shift).concat(original.slice(0, shift)),
          correct_answer: 'ABCD'[(4 - shift) % 4], explanation, marks: 1,
        };
      })),
  }));
}
