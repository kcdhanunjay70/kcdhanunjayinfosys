const examples = {
  'Longest balanced shift': [
    ['[0, 1, 0, 0, 1, 1, 0]', '6', 'The first six entries have three 0s and three 1s. All seven entries cannot split evenly.', 'మొదటి ఆరు విలువల్లో మూడు 0లు, మూడు 1లు ఉన్నాయి. మొత్తం ఏడు విలువలను సమంగా విడగొట్టలేం.'],
    ['[]', '0', 'The empty list has no segment.', 'ఖాళీ జాబితాలో ఎలాంటి భాగమూ లేదు.'],
    ['[1, 1]', '0', 'There are no 0s to balance the 1s.', '1లకు సమంగా ఉండేందుకు ఒక్క 0 కూడా లేదు.'],
  ],
  'Minimum cost route': [
    ['[[1, 4, 2], [2, 1, 5]]', '9', 'Start at the top-left 1. Move down, then right twice: 1 + 2 + 1 + 5 = 9. The other paths cost 11 and 12.', 'పై ఎడమ మూలలోని 1 నుంచి మొదలుపెట్టండి. ఒకసారి కిందికి, రెండుసార్లు కుడికి వెళ్తే 1 + 2 + 1 + 5 = 9. మిగతా మార్గాలకు 11, 12 ఖర్చవుతుంది. కాబట్టి కనీస ఖర్చు 9.', '1   4   2\n↓\n2 → 1 → 5'],
    ['[[7]]', '7', 'The start and finish are the same cell. Count its cost once.', 'మొదలు, ముగింపు ఒకే గడి. ఆ గడి ఖర్చు 7ని ఒక్కసారే లెక్కించాలి.'],
    ['[[2, 0, 3]]', '5', 'There is only one row. Move right twice and add 2 + 0 + 3 = 5.', 'ఒకే వరుస ఉంది. రెండుసార్లు కుడికి వెళ్లి 2 + 0 + 3 = 5 అని కలపాలి.'],
  ],
  'First unique badge': [
    ['[7, 3, 7, 2, 3]', '2', '7 and 3 each appear twice. 2 appears once, so it is the first unique ID.', '7, 3 రెండుసార్లు వచ్చాయి. 2 ఒక్కసారే వచ్చింది, కాబట్టి జవాబు 2.'],
    ['[4, 4]', 'NONE', '4 appears twice. No badge ID appears just once.', '4 రెండుసార్లు వచ్చింది. ఒక్కసారే వచ్చిన ID లేదు.'],
    ['[]', 'NONE', 'There are no badge IDs to check.', 'తనిఖీ చేయడానికి IDలు లేవు.'],
  ],
  'Merge maintenance windows': [
    ['[[1, 4], [4, 6], [9, 10]]', '[[1, 6], [9, 10]]', 'The first two windows touch at 4, so merge them into [1, 6]. The third starts at 9 and stays separate.', 'మొదటి రెండు సమయాలు 4 వద్ద కలుస్తాయి. వాటిని [1, 6]గా కలపండి. మూడోది 9 వద్ద మొదలవుతుంది కాబట్టి విడిగా ఉంటుంది.'],
    ['[]', '[]', 'With no windows, the merged list is also empty.', 'సమయాల జాబితా ఖాళీగా ఉంటే ఫలితం కూడా ఖాళీ జాబితాయే.'],
  ],
  'Consecutive failures': [
    ['[200, 503, 500, 599, 200]', '1', '503, 500 and 599 are consecutive failures. The run begins at index 1 when the first position is index 0.', '503, 500, 599 వరుసగా వచ్చిన failures. మొదటి స్థానాన్ని 0గా లెక్కిస్తే ఈ వరుస 1వ index వద్ద మొదలవుతుంది.'],
    ['[500, 200, 500]', '−1', '200 interrupts the run, so three consecutive failures never occur.', 'మధ్యలో 200 రావడంతో వరుస తెగిపోయింది. వరుసగా మూడు failures లేవు.'],
  ],
  'Consolidate order rows': [
    ['[(B, 10), (A, 4), (B, −3)]', '[(A, 4), (B, 7)]', 'A has 4. B has 10 − 3 = 7 after the refund. Sort the output by customer ID, so A comes first.', 'A మొత్తం 4. Bకి refund తీసేస్తే 10 − 3 = 7. ID ప్రకారం క్రమంలో పెడితే A ముందు వస్తుంది.'],
    ['[]', '[]', 'There are no orders, so there are no customer totals.', 'ఆర్డర్లు లేవు కాబట్టి కస్టమర్ మొత్తాలు కూడా లేవు.'],
  ],
};

export const interviewWorkedExamples = taskTitle => examples[taskTitle] || [];
