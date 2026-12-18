import {runCompiler} from "./compiler-runner.js";
import {createResultWriter} from './result-writer.js';
import {createCompletionWriter} from './completion-writer.js';

import {createExamStarter} from './exam-starter.js';
import {isGateDa, gateDaPricing, gateExamFee, daStudyFields, daAnalysis} from './gate-da-study.js';
import {registerLocations, validateLocation} from './student-locations.js';
import {staticWithWebp} from './static-webp.js';
import 'dotenv/config';
import {readFileSync} from 'node:fs';
import express from 'express';
import {createServer} from 'node:http';
import {Server} from 'socket.io';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {MongoClient,ObjectId} from 'mongodb';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import compression from 'compression';
import nodemailer from 'nodemailer';
import {buildResultEmail} from './result-notifications.js';
import {registerPasswordRecovery} from './password-recovery.js';
import {buildExamReview,getOwnedExamReview,questionOutcome,normalizeExamAnswer,gateScoreThirds} from './exam-review.js';
import {addTeluguAnswerFeedback, addTrilingualAnswerFeedback} from './telugu-answer-feedback.js';
import {buildSoftwareInterviewMocks} from './software-interview-mocks.js';
import {buildSoftwareInterviewFreePapers} from './software-interview-free-papers.js';
import {interviewWorkedExamples} from './software-interview-examples.js';

const {MONGODB_URI,JWT_SECRET,ADMIN_EMAIL,ADMIN_PASSWORD,PORT=3000}=process.env;
if(!MONGODB_URI || !JWT_SECRET || JWT_SECRET.length<32) throw Error('Set MONGODB_URI and JWT_SECRET (32+ characters)');
const smtpTransporter = process.env.SMTP_USER && process.env.SMTP_APP_PASSWORD
  ? nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_APP_PASSWORD
      }
    })
  : null;
function resultWhatsAppUrl(result, rank, participants) {
  const text = [
    'KCDHANUNJAY INFOSYS - Exam Result',
    `Student: ${result.name}`,
    `Student ID: ${result.studentId}`,
    `Exam: ${result.exam}`,
    `Score: ${result.score}/${result.total}`,
    `Percentage: ${result.percentage}%`,
    `Rank: ${rank} of ${participants}`
  ].join('\n');

  return `https://wa.me/919494705353?text=${encodeURIComponent(text)}`;
}
async function sendResultEmails(result, rank, participants) {
  if (!smtpTransporter) {
    console.warn('Result emails skipped: SMTP credentials not configured');
    return;
  }

  const messages = buildResultEmail(result, rank, participants);
  const sender = process.env.SMTP_USER;
  const adminEmail = process.env.RESULT_ADMIN_EMAIL || process.env.ADMIN_EMAIL;

  const recipients = [
    {
      label: 'student',
      to: result.email,
      subject: messages.studentSubject,
      text: messages.studentText
    },
    {
      label: 'admin',
      to: adminEmail,
      subject: messages.adminSubject,
      text: messages.adminText
    }
  ];

  for (const recipient of recipients) {
    if (!recipient.to) continue;

    const notification = {
      result_id: result.id,
      recipient: recipient.label,
      status: 'sending',
      created_at: new Date()
    };

    try {
      await c('result_notifications').insertOne(notification);
    } catch (claimError) {
      if (claimError.code === 11000) continue;
      console.error('Notification tracking failed:', claimError);
      continue;
    }

    try {
      await smtpTransporter.sendMail({
        from: sender,
        to: recipient.to,
        subject: recipient.subject,
        text: recipient.text
      });
      console.log(`SMTP accepted result email for ${recipient.label}`);
      try {
        await c('result_notifications').updateOne(
          {result_id: result.id, recipient: recipient.label},
          {$set: {status: 'sent', sent_at: new Date()}}
        );
      } catch (trackingError) {
        console.error(`Email accepted but status update failed for ${recipient.label}:`, trackingError.message);
      }
    } catch (error) {
      await c('result_notifications').updateOne(
        {result_id: result.id, recipient: recipient.label},
        {$set: {status: 'failed', failed_at: new Date(), error: String(error.message).slice(0, 300)}}
      ).catch(e => console.error('Notification status update failed:', e.message));
      console.error(`Result email failed for ${recipient.label}:`, error.message);
    }
  }
}
const mongo=new MongoClient(MONGODB_URI,{serverSelectionTimeoutMS:12000});

await mongo.connect();
const db=mongo.db(process.env.DB_NAME||'kcdhanunjayinfosys');
const c=name=>db.collection(name);
const indexes=[['users',{email:1},{unique:true}],['users',{phone:1},{unique:true,sparse:true}],['users',{username:1},{unique:true}],['exams',{type:1,mock:1}],['questions',{exam_id:1}],['sessions',{user_id:1,exam_id:1,status:1}],['results',{exam_id:1,score:-1,created_at:1}],['results',{attempt_id:1},{unique:true,partialFilterExpression:{attempt_id:{$type:'string'}}}],['payments',{user_id:1,exam_type:1,mock:1}],['payments',{reference_id:1},{unique:true}],['payments',{bundle_purchase_key:1},{unique:true,sparse:true}],['audit',{created_at:-1}],['result_notifications',{result_id:1,recipient:1},{unique:true}]];
await Promise.all(indexes.map(([name,key,options])=>c(name).createIndex(key,options||{})));
if(ADMIN_EMAIL&&ADMIN_PASSWORD){const email=ADMIN_EMAIL.trim().toLowerCase();if(!await c('users').findOne({email})){await c('users').insertOne({name:'Administrator',email,username:`admin_${randomUUID().slice(0,8)}`,passwordHash:await bcrypt.hash(ADMIN_PASSWORD,12),role:'admin',is_active:true,created_at:new Date()});console.log('Initial admin created');}}
const ARE_TRANSLATIONS = JSON.parse(readFileSync(new URL('./kcdi-are-translations.json', import.meta.url), 'utf8'));
const app=express();app.disable('x-powered-by');app.set('trust proxy',1);
app.use(helmet({contentSecurityPolicy:false,crossOriginEmbedderPolicy:false}));
app.use(compression());
app.use(express.json({limit:'1mb'}));
const http=createServer(app),io=new Server(http,{cors:{origin:false}});
const asyncRoute=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
const err=(res,status,message,extra={})=>res.status(status).json({success:false,message,...extra});
const id=()=>randomUUID();
const iso=v=>v instanceof Date?v.toISOString():v;
const uid=u=>String(u._id);
registerLocations(app,asyncRoute);
const pub=u=>({id:uid(u),name:u.name,email:u.email,phone:u.phone||'',username:u.username,role:u.role,location:u.location||null});
const loginLifetimeSeconds=12*60*60;
const studentPresenceMs=150_000;
const studentPageExitMs=10_000;
const versionFilter=u=>({tokenVersion:u.tokenVersion??{$exists:false}});
const tokenFor=(u,sessionId)=>jwt.sign({sub:uid(u),tv:u.tokenVersion||0,...(sessionId?{sid:sessionId}:{})},JWT_SECRET,{expiresIn:loginLifetimeSeconds});
const getUser=async token=>{
  let p;
  try{p=jwt.verify(token,JWT_SECRET);}catch{return null;}
  if(!ObjectId.isValid(p.sub))return null;
  let u=await c('users').findOne({_id:new ObjectId(p.sub)});
  if(!u||u.is_active===false||(Number.isInteger(p.tv)?p.tv:0)!==(u.tokenVersion||0))return null;
  if(u.role==='student'){
    // On its first authenticated request, a pre-deploy token can claim its remaining lifetime.
    const sessionId=p.sid||createHash('sha256').update(token).digest('hex');
    if(!p.sid&&u.loginSession===undefined&&Number.isFinite(p.exp)){
      const filter={_id:u._id,role:'student',is_active:{$ne:false},...versionFilter(u)};
      const loginSession={id:sessionId,version:u.tokenVersion||0,expiresAt:new Date(p.exp*1000)};
      u=await c('users').findOneAndUpdate({...filter,loginSession:{$exists:false}},
        {$set:{loginSession}},{returnDocument:'after'})
        ||await c('users').findOne({...filter,'loginSession.id':sessionId});
    }
    const now=new Date();
    if(u?.loginSession?.id!==sessionId||u.loginSession.expiresAt<=now||u.loginSession.leaseUntil<=now)return null;
  }
  return u;
};
const bearer=req=>/^Bearer (.+)$/i.exec(req.headers.authorization||'')?.[1]||'';
const optionalAuth=asyncRoute(async(req,res,next)=>{req.user=await getUser(bearer(req));next()});
const auth=asyncRoute(async(req,res,next)=>{req.user=await getUser(bearer(req));if(!req.user)return err(res,401,'Login required');next()});
const admin=(req,res,next)=>req.user.role==='admin'?next():err(res,403,'Admin access required');
const secure=(route,handler)=>app.get(route,auth,admin,asyncRoute(handler));
const rate=rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:'draft-7',legacyHeaders:false});
const sendRecoveryEmail = process.env.BREVO_API_KEY && process.env.PASSWORD_RESET_SENDER
  ? async ({to, subject, text}) => {
      const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {'api-key':process.env.BREVO_API_KEY,'Content-Type':'application/json'},
        body: JSON.stringify({
          sender:{email:process.env.PASSWORD_RESET_SENDER,name:'KCDHANUNJAY INFOSYS'},
          to:[{email:to}],subject,textContent:text
        }),
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) throw new Error('Password reset email provider rejected the request');
    }
  : smtpTransporter
    ? (message) => smtpTransporter.sendMail({from:process.env.SMTP_USER,...message})
    : null;
registerPasswordRecovery(app, {users:c('users'),secret:JWT_SECRET,sendEmail:sendRecoveryEmail});
const clean=s=>String(s??'').trim();
const validEmail=s=>/^\S+@\S+\.\S+$/.test(s);
const validPhone=s=>/^\d{10}$/.test(s);
const cleanUser=u=>({id:uid(u),name:u.name,email:u.email,phone:u.phone||'',username:u.username,is_active:u.is_active!==false,is_paid:false,paid_exams:[],location:u.location||null,password_status:'Set securely',created_at:iso(u.created_at)});
async function createUser(body){const {name,email,phone,password}=body||{};if(clean(name).length<2||!validEmail(clean(email))||!validPhone(clean(phone))||typeof password!=='string'||password.length<8||password.length>128)throw Object.assign(new Error('Valid name, email, 10-digit mobile and password (8-128 characters) required'),{status:400});const location=await validateLocation(body?.location);const u={name:clean(name),email:clean(email).toLowerCase(),phone:clean(phone),...(location?{location}:{}),username:`student_${id().slice(0,12)}`,passwordHash:await bcrypt.hash(password,12),role:'student',is_active:true,created_at:new Date()};try{const r=await c('users').insertOne(u);u._id=r.insertedId;return u;}catch(e){if(e.code===11000)throw Object.assign(new Error('Email or mobile already registered'),{status:409});throw e;}}
app.get('/api/health', asyncRoute(async (req, res) => {
  await db.command({ ping: 1 });
  const revision = process.env.RENDER_GIT_COMMIT;
  res.set('Cache-Control', 'no-store');
  res.json({
    success: true,
    database: 'connected',
    ...(/^[a-f0-9]{40}$/.test(revision) ? { revision } : {}),
  });
}));
app.post('/api/auth/register',rate,asyncRoute(async(req,res)=>{const u=await createUser(req.body);res.status(201).json({success:true,username:u.username});}));
app.post('/api/auth/login',rate,asyncRoute(async(req,res)=>{
  const {email,password,role}=req.body||{};
  if(typeof email!=='string'||typeof password!=='string')return err(res,400,'Credentials required');
  const key=clean(email);
  const u=await c('users').findOne({$or:[{email:key.toLowerCase()},{phone:key},{username:key}]});
  if(!u||u.is_active===false||!await bcrypt.compare(password,u.passwordHash)||(role&&role!==u.role))return err(res,401,'Invalid credentials');

  const now=new Date();
  const version=u.tokenVersion||0;
  const sessionId=u.role==='student'?id():null;
  if(sessionId){
    const claim=await c('users').updateOne({
      _id:u._id,role:'student',is_active:{$ne:false},passwordHash:u.passwordHash,...versionFilter(u),
      $or:[{'loginSession.expiresAt':{$exists:false}},{'loginSession.expiresAt':{$lte:now}},
        {'loginSession.version':{$ne:version}},{'loginSession.leaseUntil':{$exists:false}},
        {'loginSession.leaseUntil':{$lte:now}}],
    },{$set:{loginSession:{id:sessionId,version,expiresAt:new Date(now.getTime()+loginLifetimeSeconds*1000),leaseUntil:new Date(now.getTime()+studentPresenceMs)}}});
    if(!claim.matchedCount)return err(res,409,'Your account is still active in another tab or device. Close it or log out there, then retry. If you just closed the tab, wait a few seconds.',{code:'STUDENT_SESSION_ACTIVE'});
  }

  try{
    await c('login_logs').insertOne({id:id(),user_id:uid(u),name:u.name,email:u.email,ip_address:req.ip,login_time:now});
  }catch(error){
    if(sessionId)await c('users').updateOne({_id:u._id,'loginSession.id':sessionId},{$set:{loginSession:null}});
    throw error;
  }
  res.json({success:true,token:tokenFor(u,sessionId),user:pub(u)});
}));
app.post('/api/auth/logout',asyncRoute(async(req,res)=>{
  const u=await getUser(bearer(req));
  if(u?.role==='student'){
    await c('users').updateOne({_id:u._id,...versionFilter(u),'loginSession.id':u.loginSession.id},
      {$set:{loginSession:null}});
  }
  res.json({success:true});
}));
app.post('/api/auth/session-presence',auth,asyncRoute(async(req,res)=>{
  const u=req.user;
  if(u.role!=='student')return err(res,403,'Student access required');
  const {pageId,leaving}=req.body||{};
  if(typeof pageId!=='string'||!/^[0-9a-f-]{36}$/.test(pageId)||typeof leaving!=='boolean')
    return err(res,400,'Invalid session presence');
  const now=new Date();
  const filter={_id:u._id,role:'student',is_active:{$ne:false},...versionFilter(u),
    'loginSession.id':u.loginSession.id,'loginSession.expiresAt':{$gt:now},
    $or:[{'loginSession.leaseUntil':{$exists:false}},{'loginSession.leaseUntil':{$gt:now}}]};
  if(leaving){
    await c('users').updateOne({...filter,'loginSession.pageId':pageId},
      {$min:{'loginSession.leaseUntil':new Date(now.getTime()+studentPageExitMs)}});
    return res.sendStatus(204);
  }
  const renewed=await c('users').updateOne(filter,
    {$set:{'loginSession.pageId':pageId,'loginSession.leaseUntil':new Date(now.getTime()+studentPresenceMs)}});
  if(!renewed.matchedCount)return err(res,401,'Login required');
  res.sendStatus(204);
}));
app.get('/api/auth/verify',auth,(req,res)=>res.json({success:true,user:pub(req.user)}));
app.patch('/api/profile',auth,rate,asyncRoute(async(req,res)=>{
  if(req.user.role!=='student' && req.user.role!=='admin')
  return err(res,403,'Profile access denied');

if(req.user.role==='admin'){
  const body=req.body;

  if(!body || typeof body!=='object' || Array.isArray(body) ||
     Object.keys(body).length!==2 ||
     typeof body.currentPassword!=='string' ||
     typeof body.phone!=='string')
    return err(res,400,'Phone and current password required');

  if(!await bcrypt.compare(body.currentPassword,req.user.passwordHash))
    return err(res,403,'Incorrect current password');

  const phone=clean(body.phone);
  if(!validPhone(phone))
    return err(res,400,'Mobile number must contain 10 digits');

  try{
    const updated=await c('users').findOneAndUpdate(
      {_id:req.user._id,role:'admin',is_active:{$ne:false}},
      {$set:{phone,updated_at:new Date()}},
      {returnDocument:'after'}
    );

    if(!updated)return err(res,404,'Admin not found');
    return res.json({success:true,user:pub(updated)});
  }catch(e){
    if(e.code===11000)
      return err(res,409,'Mobile number already registered');
    throw e;
  }
}
  const body=req.body;
  if(!body||typeof body!=='object'||Array.isArray(body))return err(res,400,'Invalid profile data');
  const allowed=['name','email','phone','currentPassword','location'];
  const keys=Object.keys(body);
  if(!keys.length||keys.some(k=>!allowed.includes(k)))return err(res,400,'Only name, email, phone and location can be updated');
  if(typeof body.currentPassword!=='string'||!body.currentPassword)return err(res,400,'Current password required');
  if(!await bcrypt.compare(body.currentPassword,req.user.passwordHash))return err(res,403,'Incorrect current password');
  if(!keys.some(k=>k!=='currentPassword'))return err(res,400,'At least one profile field is required');
  const updates={};
  if(keys.includes('location'))updates.location=await validateLocation(body.location);
  for(const field of keys.filter(k=>k!=='currentPassword'&&k!=='location')){
    if(typeof body[field]!=='string')return err(res,400,'Invalid '+field);
    updates[field]=clean(body[field]);
  }
  if(updates.name!==undefined&&(updates.name.length<2||updates.name.length>100))return err(res,400,'Name must be 2-100 characters');
  if(updates.email!==undefined){updates.email=updates.email.toLowerCase();if(!validEmail(updates.email)||updates.email.length>254)return err(res,400,'Invalid email address');}
  if(updates.phone!==undefined&&!validPhone(updates.phone))return err(res,400,'Mobile number must contain 10 digits');
  try{
    const updated=await c('users').findOneAndUpdate({_id:req.user._id,role:'student',is_active:{$ne:false}},{$set:{...updates,updated_at:new Date()}},{returnDocument:'after'});
    if(!updated)return err(res,404,'Student not found');
    res.json({success:true,user:pub(updated)});
  }catch(e){
    if(e.code===11000)return err(res,409,'Email or mobile already registered');
    throw e;
  }
}));
app.patch('/api/auth/change-password',auth,rate,asyncRoute(async(req,res)=>{
  if(req.user.role!=='student')return err(res,403,'Student access required');
  const {currentPassword,newPassword}=req.body||{};
  if(typeof currentPassword!=='string'||!currentPassword)return err(res,400,'Current password required');
  if(typeof newPassword!=='string'||newPassword.length<8||newPassword.length>128)return err(res,400,'New password must be 8-128 characters');
  if(currentPassword===newPassword)return err(res,400,'New password must be different from current password');
  if(!await bcrypt.compare(currentPassword,req.user.passwordHash))return err(res,403,'Incorrect current password');
  const passwordHash=await bcrypt.hash(newPassword,12);
  const result=await c('users').updateOne({_id:req.user._id,role:'student',is_active:{$ne:false},passwordHash:req.user.passwordHash},{$set:{passwordHash,password_changed_at:new Date(),updated_at:new Date()},$inc:{tokenVersion:1}});
  if(!result.matchedCount)return err(res,409,'Password changed or account unavailable. Please log in again');
  res.json({success:true,message:'Password changed successfully'});
}));
const LEGACY_FREE_EXAM_ID='1abd5f62-531d-4d29-9881-a28c92a515b3';
const dscSgtPaymentType='ap dsc sgt';
const isDscSgtExam=exam=> {
  if(exam?.type===dscSgtPaymentType)return true;
  const fields=[exam?.title,exam?.type,exam?.subject]
    .map(value=>String(value||'').toLowerCase().replace(/[^a-z0-9]+/g,'-'));
  const schoolAssistant=/\b(?:school-?assist(?:ant|atnt)s?|dsc-(?:\d{4}-)?sa|sa-math(?:s|ematics)?)\b/;
  const sgt=/\b(?:sgt|secondary-grade-teachers?)\b/;
  const category=fields.find(field=>schoolAssistant.test(field)||sgt.test(field));
  return Boolean(category&&!schoolAssistant.test(category)&&sgt.test(category));
};
const softwareInterviewFeeInr=12;
const isSoftwareInterviewType=type=>String(type||'').startsWith('btech-software-interviews-');
const isSupportedGatePaper = type => ['gate da 2024','gate da 2025','gate da 2026','gate da full length','gate cs 2026 set 1','gate cs 2026 set 2','gate cs 2025 set 1','gate cs 2025 set 2','gate cs 2024 set 1','gate cs 2024 set 2','gate cs 2023','gate cs 2022','gate cs 2021'].includes(type);
const freeGateExamId='81fca26e-6865-4193-b42f-8352bdd3ea28';
const gateFeeInr=100;
const gatePaymentPrefix='gate-exam:';
const individualPaymentPrefix='exam-access:';
const studentPaymentPrefix='student-exam-access:';
const gateDaBundle={
  type:'gate da bundle', mock:'gate-da-bundle-10-v1', title:'GATE DA 10-Mock Bundle', amount:299,
  ids:[
    '3a810bc8-c0f3-4124-86ca-ab9ba2066e63','4dbc8a48-b97b-4cd5-a4fb-b48f7efa3890',
    '0bf8dc8a-e3a7-40d9-abb4-b2af3dc3ab71','432e3d5c-0a31-4c9a-9865-2bb5478b4b1d',
    'b16cb8f1-3c9c-40c7-aa0b-ff4b4752c0b2','9fc97d12-09e9-4a2f-9aa6-e5b723481cea',
    'e7a087d6-0e31-460d-a382-8573c4dabc91','e647b61c-bc59-4d25-8d1c-5a89926c318a',
    'f8426963-eb63-4dda-ab6b-3979f1930e73','a9dfb8c4-8279-418b-8171-de98f213975f',
  ],
};
const bundleKey={exam_type:gateDaBundle.type,mock:gateDaBundle.mock};
const bundlePayment=key=>key.exam_type===bundleKey.exam_type&&key.mock===bundleKey.mock;
const bundleMember=e=>gateDaBundle.ids.includes(e.id)&&isGateDa(e)&&e.id!==freeGateExamId&&
  !e.is_archived&&!e.is_locked&&e.question_count===65&&e.total_marks===100&&e.duration===180;
const approvedBundle=user=>c('payments').findOne(
  {user_id:uid(user),...bundleKey,status:'paid',amount:gateDaBundle.amount},
  {projection:{_id:0,bundle_exam_ids:1}}
);
const isGateExam=exam=>[exam?.type,exam?.subject,exam?.title].some(value=>/\bgate\b/i.test(String(value||'')));
const examPaymentType=exam=>exam.legacy_payment_type||exam.type;
const examPaymentMock=exam=>isGateExam(exam)?gatePaymentPrefix+exam.id
  :exam.individual_payment===true?individualPaymentPrefix+exam.id:exam.mock;
const saMathExpansionIds = new Set([
  '75d7d659-ae89-40d8-b5eb-3d3caba82067',
  '9abcabe8-b847-4a28-bf72-36eaa6460cf1',
  '6c722ab8-46b1-434a-ad11-3b0d8b3f80bf',
  '1dbff8a1-bdb1-4d1a-a77e-e326b46fa1d5',
  '81cf20d0-4ca9-4573-bc9e-bc763e880050',
  '706558c7-271e-496e-afd6-38cd4c8130a4',
  'a75c5495-2851-4218-84e3-ab383f0eac9c',
  'bc5d431a-ad3f-4458-af9c-196e5baa70f6',
  '11526871-0d5e-4edb-92ca-1db9a418ce23',
  '839fdeca-90d1-409a-a7f6-8771291a2bd4',
]);
const saMathSectionOrder = [
  ['General Knowledge and Current Affairs',20],
  ['Perspective in Education',10],
  ['Classroom Implications of Educational Psychology',10],
  ['Mathematics Content',80],
  ['Mathematics Methodology',40]
].flatMap(([section,count])=>Array(count).fill(section));
const examRankGroup = result => ({
  exam_id:result.exam_id,
  ...(saMathExpansionIds.has(result.exam_id)&&{total:result.total})
});
const examRankKey = result => JSON.stringify(examRankGroup(result));

const isSaMathematicsMock2027=exam=>exam?.type==='ap dsc sa mathematics mock 2027' &&
  exam.title==='SA Mathematics Mock Exam 2027';
function mockAccessType(exam){
  if(isSaMathematicsMock2027(exam))return null;
  if(isDscSgtExam(exam))return 'free';
  if(isGateExam(exam))return exam.id===freeGateExamId?'free':'paid';
  const title=String(exam?.title||'');
  const marker=/\b(?:mock(?:\s+(?:test|exam|paper))?|practice\s+test)\b/i;
  const match=title.match(/\b(?:mock(?:\s+(?:test|exam|paper))?|practice\s+test)\s*[-–—:#]?\s*(\d+)\b/i);
  const mock=String(exam?.mock??'').trim();
  if(!match&&!marker.test(title)&&!/^\d+$/.test(mock))return null;
  const number=match?.[1]||mock;
  return /^0*1$/.test(number)?'free':'paid';
}
const accessType=e=>e?.access_override===true?e.access_type:mockAccessType(e)||
  (e?.access_type==='free'||(!e?.access_type&&e?.id===LEGACY_FREE_EXAM_ID)?'free':'paid');
const studentAccessMode=(exam,user)=>user?.role==='student'&&Object.hasOwn(user.exam_access_modes??{},exam.id)
  ? user.exam_access_modes[exam.id]:null;
const isFreeRegisteredExam=(exam,user)=>Boolean(exam&&(
  (studentAccessMode(exam,user)??accessType(exam))==='free'||
  (!studentAccessMode(exam,user)&&exam.access_override!==true&&!mockAccessType(exam)&&hasComplimentaryAccess(user))));
const studentExamPaymentMock=(exam,user)=>studentAccessMode(exam,user)==='paid'&&accessType(exam)==='free'
  ? studentPaymentPrefix+exam.id:examPaymentMock(exam);
async function hasExamPayment(exam,user){
  const type=examPaymentType(exam);
  const mock=studentExamPaymentMock(exam,user);
  if(await paid(user,type,mock))return true;
  return studentAccessMode(exam,user)==='paid'&&mock!==studentPaymentPrefix+exam.id&&
    await paid(user,type,studentPaymentPrefix+exam.id);
}
const COMPLIMENTARY_TEST_STUDENT_ID='6b113b0d068dd6b44b338b9e';
const hasComplimentaryAccess=u=>u?.role==='student'&&uid(u)===COMPLIMENTARY_TEST_STUDENT_ID;
const gateDaQaExams=new Map([
  ['3a810bc8-c0f3-4124-86ca-ab9ba2066e63','gate da 2024'],
  ['4dbc8a48-b97b-4cd5-a4fb-b48f7efa3890','gate da 2025'],
  ['0bf8dc8a-e3a7-40d9-abb4-b2af3dc3ab71','gate da 2026'],
]);
const isGateDaQaExam=e=>gateDaQaExams.has(e?.id)&&gateDaQaExams.get(e.id)===e.type;
const hasGateDaQaAccess=(exam,user)=>hasComplimentaryAccess(user)&&studentAccessMode(exam,user)!=='paid'&&isGateDaQaExam(exam)&&
  exam.qa_access_until instanceof Date&&exam.qa_access_until.getTime()>Date.now();

function validateRequiredLanguages(value){
  if(!Array.isArray(value) ||
     !value.length ||
     value.some(x=>typeof x!=='string' || !['en','te','hi'].includes(x)) ||
     new Set(value).size!==value.length ||
     !value.includes('en')){
    throw Object.assign(
      new Error('required_languages must contain en and may include te, hi without duplicates'),
      {status:400}
    );
  }
  return value;
}

function isDscSocialGrandMock(exam){
  const title=clean(exam.title).replace(/[–—-]/g,' ').replace(/\s+/g,' ');
  return /^(?:AP )?DSC(?: 2026)? (?:SA|School Assistants?) Social(?: Studies)? (?:Grand )?Mock(?: Tests?| Exams?)? (?:0?[1-9]|10)(?: Trilingual)?$/i.test(title);
}
const examPublic=e=>({id:e.id,title:e.title,subject:e.subject,duration:e.duration,total_marks:isDscSocialGrandMock(e)?80:e.total_marks,type:e.type,mock:e.mock,question_count:e.question_count||0,required_languages:e.required_languages||['en'],access_type:accessType(e),access_policy:e.access_override===true?null:isGateExam(e)?'gate-paid-policy':isDscSgtExam(e)?'dsc-sgt-free':mockAccessType(e)?'mock-01':null,...((isGateExam(e)||e.individual_payment===true)&&{payment_mock:examPaymentMock(e)}),...(e.legacy_payment_type&&{payment_type:examPaymentType(e)}),...(isGateDa(e)&&{gate_paper:'DA'}),...(accessType(e)==='paid'&&(isGateExam(e)?{fee_inr:gateExamFee(e,gateFeeInr),...(gateDaPricing(e)&&{gate_da_pricing:gateDaPricing(e)})}:isSoftwareInterviewType(e.type)?{fee_inr:softwareInterviewFeeInr}:{})),is_archived:e.is_archived===true,created_at:e.created_at});
function studentExamPublic(exam,user) {
  const info=examPublic(exam);
  const mode=studentAccessMode(exam,user);
  if(mode)info.access_type=mode;
  if(mode==='paid'&&accessType(exam)==='free'){
    info.payment_mock=studentExamPaymentMock(exam,user);
    info.fee_inr=studentPaymentFee(exam);
    delete info.gate_da_pricing;
  }
  return info;
}
app.post('/api/admin/create-exam',auth,admin,asyncRoute(async(req,res)=>{const b=req.body||{};if(!clean(b.title)||!(Number(b.duration)>0&&Number(b.duration)<=480))return err(res,400,'Title and duration (1-480 minutes) required');if(!['free','paid'].includes(b.access_type))return err(res,400,'Choose FREE or PAID exam access');const e={id:id(),title:clean(b.title),subject:clean(b.subject),duration:Number(b.duration),total_marks:Number(b.total_marks)||0,type:clean(b.type||b.subject||b.title).toLowerCase(),mock:clean(b.mock),access_type:b.access_type,required_languages:validateRequiredLanguages(b.required_languages??['en']),question_count:0,created_at:new Date()};e.access_type=accessType(e);await c('exams').insertOne(e);res.status(201).json({success:true,exam:examPublic(e)});}));
secure('/api/admin/exams',async(req,res)=>{
  const records=c('exams').find().sort({created_at:-1,_id:-1});
  if(req.query.scope!=='all')records.limit(500);
  res.json({exams:(await records.toArray()).map(e=>({
  ...examPublic(e),
  is_locked:e.is_locked===true,
  ...(isGateDaQaExam(e)&&{qa_test_access:{expires_at:e.qa_access_until?.toISOString()??null}}),
}))});
});
app.patch('/api/admin/exams/:id/qa-test-access',auth,admin,asyncRoute(async(req,res)=>{
  const {enabled}=req.body||{};
  const id=req.params.id;
  if(typeof enabled!=='boolean')return err(res,400,'Choose whether to enable test access');
  if(!gateDaQaExams.has(id))return err(res,404,'Test access is unavailable for this exam');
  const expiresAt=enabled?new Date(Date.now()+30*60*1000):null;
  const updated=await c('exams').updateOne(
    {id,type:gateDaQaExams.get(id),...(enabled&&{is_archived:{$ne:true},is_locked:{$ne:true}})},
    enabled?{$set:{qa_access_until:expiresAt}}:{$unset:{qa_access_until:''}}
  );
  if(!updated.matchedCount)return err(res,409,'Exam not available for test access');
  res.json({success:true,expires_at:expiresAt});
}));
const examAccessUpdate=(exam,access,actor,now)=>({
  access_type:access,access_override:true,access_updated_at:now,access_updated_by:actor,
  ...(exam.access_override!==true&&accessType(exam)==='free'&&!isGateExam(exam)&&{individual_payment:true})
});
app.patch('/api/admin/exams/access-selected',auth,admin,asyncRoute(async(req,res)=>{
  const {exam_ids:ids,access_type:access}=req.body??{};
  if(!['free','paid'].includes(access)||!Array.isArray(ids)||ids.length<1||ids.length>500||
    ids.some(id=>typeof id!=='string'||!id.trim()||id.length>128)||new Set(ids).size!==ids.length)
    return err(res,400,'Select 1–500 distinct exams and choose FREE or PAID');
  const changed=await mongo.withSession(session=>session.withTransaction(async()=>{
    const exams=await c('exams').find({id:{$in:ids},is_archived:{$ne:true}},{session}).toArray();
    if(exams.length!==ids.length)
      throw Object.assign(new Error('A selected exam is archived or missing. Refresh and try again.'),{status:409});
    const now=new Date();
    const updates=exams.filter(exam=>accessType(exam)!==access).map(exam=>({
      updateOne:{filter:{id:exam.id},update:{$set:examAccessUpdate(exam,access,uid(req.user),now)}}
    }));
    if(!updates.length)return 0;
    return (await c('exams').bulkWrite(updates,{session})).modifiedCount;
  }));
  res.json({success:true,changed,access_type:access});
}));
app.patch('/api/admin/exams/:id/access',auth,admin,asyncRoute(async(req,res)=>{const access=clean(req.body?.access_type).toLowerCase();if(!['free','paid'].includes(access))return err(res,400,'access_type must be free or paid');const exam=await c('exams').findOne({id:req.params.id});if(!exam)return err(res,404,'Exam not found');if(accessType(exam)===access)return res.json({success:true,exam:examPublic(exam)});
const result=await c('exams').findOneAndUpdate({
  id:exam.id,access_updated_at:exam.access_updated_at??null
},{$set:examAccessUpdate(exam,access,uid(req.user),new Date())},{returnDocument:'after'});
if(!result)return err(res,409,'Exam access changed. Refresh and try again.');
res.json({success:true,exam:examPublic(result)});}));
app.patch('/api/admin/exams/:id/edit',auth,admin,asyncRoute(async(req,res)=>{
  const b=req.body||{};
  const updates={};

  if(b.title!==undefined){
    if(typeof b.title!=='string'||!clean(b.title))
      return err(res,400,'Valid title required');
    updates.title=clean(b.title);
  }

  if(b.subject!==undefined){
    if(typeof b.subject!=='string')
      return err(res,400,'Invalid subject');
    updates.subject=clean(b.subject);
  }

  if(b.required_languages!==undefined){
    updates.required_languages=validateRequiredLanguages(b.required_languages);
  }

  if(b.duration!==undefined){
    if(!Number.isInteger(b.duration)||b.duration<1||b.duration>480)
      return err(res,400,'Duration must be a whole number from 1 to 480 minutes');
    updates.duration=b.duration;
  }

  if(b.total_marks!==undefined){
    if(!Number.isFinite(b.total_marks)||b.total_marks<0)
      return err(res,400,'Total marks must be a nonnegative number');
    updates.total_marks=b.total_marks;
  }

  if(!Object.keys(updates).length)
    return err(res,400,'No valid changes');

  const previous=await c('exams').findOne({id:req.params.id});
  if(!previous)return err(res,404,'Exam not found');

  updates.updated_at=new Date();
  updates.updated_by=uid(req.user);

  const result=await c('exams').findOneAndUpdate(
    {id:req.params.id},
    {$set:updates},
    {returnDocument:'after'}
  );

  await c('audit').insertOne({
    action:'exam_details_updated',
    exam_id:req.params.id,
    admin_id:uid(req.user),
    before:{title:previous.title,subject:previous.subject,duration:previous.duration,total_marks:previous.total_marks},
    after:{title:result.title,subject:result.subject,duration:result.duration,total_marks:result.total_marks},
    created_at:new Date()
  });

  res.json({success:true,exam:examPublic(result)});
}));
app.patch('/api/admin/exams/:id/archive',auth,admin,asyncRoute(async(req,res)=>{const archived=req.body?.is_archived;if(typeof archived!=='boolean')return err(res,400,'is_archived must be boolean');const result=await c('exams').findOneAndUpdate({id:req.params.id},{$set:{is_archived:archived,archive_updated_at:new Date(),archive_updated_by:uid(req.user)}},{returnDocument:'after'});if(!result)return err(res,404,'Exam not found');res.json({success:true,message:archived?'Exam archived':'Exam restored',exam:{...examPublic(result),is_archived:result.is_archived===true}});}));
const bulkExamError=(status,message)=>
  Object.assign(new Error(message),{status});

const protectedDeleteReason=examId=>{
  if(examId===LEGACY_FREE_EXAM_ID)
    return 'Legacy free exam is protected';
  if(gateDaBundle.ids.includes(examId))
    return 'GATE DA bundle exam is protected';
  return null;
};

const validBulkExamIds=ids=>
  Array.isArray(ids)&&ids.length>=1&&ids.length<=25&&
  ids.every(id=>typeof id==='string'&&
    /^[a-zA-Z0-9_-]{1,128}$/.test(id))&&
  new Set(ids).size===ids.length;

async function permanentlyDeleteExam(examId){
  const protection=protectedDeleteReason(examId);
  if(protection)throw bulkExamError(409,protection);

  return mongo.withSession(session=>session.withTransaction(async()=>{
    const exam=await c('exams').findOneAndUpdate(
      {id:examId,is_archived:true},
      {$inc:{attempt_start_revision:1}},
      {session,returnDocument:'after'}
    );

    if(!exam)
      throw bulkExamError(409,'Exam not found or not archived');

    const active=await c('sessions').findOne({
      exam_id:examId,
      status:'active',
      expires_at:{$gte:new Date(Date.now()-60000)}
    },{session});

    if(active)
      throw bulkExamError(409,'Active attempt exists. Wait until it finishes.');

    const counts={};

    for(const name of ['questions','results','sessions']){
      counts[name]=(await c(name).deleteMany(
        {exam_id:examId},{session}
      )).deletedCount;
    }

    counts.completions=(await c('completions').deleteMany(
      {'details.exam_id':examId},{session}
    )).deletedCount;

    if(/^[a-zA-Z0-9_-]{1,128}$/.test(examId)){
      const field='exam_access_modes.'+examId;

      await c('users').updateMany(
        {[field]:{$exists:true}},
        {$unset:{[field]:''}},
        {session}
      );
    }

    counts.exams=(await c('exams').deleteOne(
      {id:examId,is_archived:true},{session}
    )).deletedCount;

    if(counts.exams!==1)
      throw bulkExamError(409,'Exam could not be deleted');

    return counts;
  }));
}

app.delete('/api/admin/exams/:id',auth,admin,asyncRoute(async(req,res)=>{
  const examId=clean(req.params.id);

  if(req.body?.confirmation!=='DELETE')
    return err(res,400,'Type DELETE to confirm');

  const counts=await permanentlyDeleteExam(examId);

  res.json({
    success:true,
    message:'Exam permanently deleted successfully',
    deletedQuestions:counts.questions,
    counts
  });
}));

app.post('/api/admin/exams/bulk-archive',auth,admin,asyncRoute(async(req,res)=>{
  const {exam_ids:ids,is_archived:archived}=req.body??{};

  if(!validBulkExamIds(ids)||typeof archived!=='boolean')
    return err(res,400,'Select 1-25 distinct exams and a valid archive action');

  const items=[];

  for(const examId of ids){
    try{
      const filter={
        id:examId,
        is_archived:archived?{$ne:true}:true
      };

      const exam=await c('exams').findOneAndUpdate(
        filter,
        {$set:{
          is_archived:archived,
          archive_updated_at:new Date(),
          archive_updated_by:uid(req.user)
        }},
        {returnDocument:'after'}
      );

      items.push({
        id:examId,
        status:exam?'success':'skipped',
        message:exam
          ?(archived?'Archived':'Restored')
          :'Exam missing or already in requested state'
      });

    }catch(error){
      console.error('Bulk archive/restore failed',examId,error);
      items.push({
        id:examId,
        status:'failed',
        message:'Archive or restore failed'
      });
    }
  }

  res.json({success:true,items});
}));

app.post('/api/admin/exams/bulk-delete-preview',auth,admin,asyncRoute(async(req,res)=>{
  const ids=req.body?.exam_ids;

  if(!validBulkExamIds(ids))
    return err(res,400,'Select 1-25 distinct exams');

  const items=[];

  for(const examId of ids){
    const exam=await c('exams').findOne({id:examId});

    let reason=protectedDeleteReason(examId);

    if(!reason&&!exam)
      reason='Exam not found';

    if(!reason&&exam.is_archived!==true)
      reason='Archive the exam first';

    if(!reason){
      const active=await c('sessions').findOne({
        exam_id:examId,
        status:'active',
        expires_at:{$gte:new Date(Date.now()-60000)}
      },{projection:{_id:1}});

      if(active)reason='Active attempt exists';
    }

    if(reason){
      items.push({
        id:examId,
        title:exam?.title||examId,
        status:'skipped',
        message:reason
      });

      continue;
    }

    const [questions,sessions,results,completions,studentAccess]=
      await Promise.all([
        c('questions').countDocuments({exam_id:examId}),
        c('sessions').countDocuments({exam_id:examId}),
        c('results').countDocuments({exam_id:examId}),
        c('completions').countDocuments({'details.exam_id':examId}),
        c('users').countDocuments({
          ['exam_access_modes.'+examId]:{$exists:true}
        })
      ]);

    items.push({
      id:examId,
      title:exam.title,
      status:'eligible',
      counts:{
        exams:1,questions,sessions,results,
        completions,studentAccess
      }
    });
  }

  res.json({
    success:true,
    items,
    paymentsRetained:true
  });
}));

app.post('/api/admin/exams/bulk-delete',auth,admin,asyncRoute(async(req,res)=>{
  const {exam_ids:ids,confirmation}=req.body??{};

  if(!validBulkExamIds(ids))
    return err(res,400,'Select 1-25 distinct exams');

  if(confirmation!=='DELETE')
    return err(res,400,'Type DELETE to confirm');

  const items=[];

  for(const examId of ids){
    try{
      const counts=await permanentlyDeleteExam(examId);

      items.push({
        id:examId,
        status:'success',
        message:'Permanently deleted',
        counts
      });

    }catch(error){
      if(error.status===409){
        items.push({
          id:examId,
          status:'skipped',
          message:error.message
        });
      }else{
        console.error('Bulk deletion failed',examId,error);

        items.push({
          id:examId,
          status:'failed',
          message:'Deletion failed'
        });
      }
    }
  }

  res.json({
    success:true,
    items,
    paymentsRetained:true
  });
}));

app.get('/api/exams/catalog',auth,asyncRoute(async(req,res)=>{
  if(req.user.role!=='student'&&req.user.role!=='admin')return err(res,403,'Login required');
  const visible=req.user.role==='admin'?{}:{is_archived:{$ne:true}};
  const interviewTypes=/^btech-software-interviews-/;
  const [otherExams,interviewExams]=await Promise.all([
    c('exams').find({...visible,type:{$not:interviewTypes}}).sort({created_at:-1}).limit(500).toArray(),
    c('exams').find({...visible,type:interviewTypes}).sort({created_at:-1}).toArray(),
  ]);
  const exams=[...otherExams,...interviewExams];
  const complimentary=hasComplimentaryAccess(req.user);
  const bundle=await approvedBundle(req.user);
  const bundleAvailable=gateDaBundle.ids.every(id=>exams.some(e=>e.id===id&&bundleMember(e)));
  res.json({success:true,
    ...(bundleAvailable&&{gateDaBundle:{title:gateDaBundle.title,amount:gateDaBundle.amount,type:gateDaBundle.type,mock:gateDaBundle.mock,owned:Boolean(bundle)}}),
    exams:exams.map(exam=>{
    const details=studentExamPublic(exam,req.user);
    const mode=studentAccessMode(exam,req.user);
    if(bundle?.bundle_exam_ids?.includes(exam.id)&&!(mode==='paid'&&accessType(exam)==='free'))details.bundle_unlocked=true;
    if(!mode&&complimentary&&isFreeRegisteredExam(exam,req.user))details.access_type='free';
    return details;
  })});
}));
// Allow only images stored in frontend/assets.
function questionImagePath(value) {
  const v = clean(value);
  return /^\/assets\/[a-zA-Z0-9_./-]+\.(?:jpg|jpeg|png|webp|gif)$/i.test(v)
    && !v.includes('..') ? v : '';
}

function normalizeHeadingTranslations(value) {
  const entries = ['en', 'te', 'hi']
    .filter(lang => typeof value?.[lang] === 'string' && value[lang].trim())
    .map(lang => [lang, value[lang].trim()]);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

const june18Shift2Title = 'AP DSC SGT 2025 - 18 June Shift 2 (Telugu Medium)';
const june18Shift2Overrides = new Map([
  ['39226614034', { awardAll: true, correctAnswers: ['A', 'B', 'C', 'D'] }],
  ['39226614158', { awardAll: false, correctAnswers: ['B', 'C'] }],
]);

const constableBookletBTitle = 'AP Police Constable 2025 - 01 June Mains Booklet B';
const constableBookletBOverrides = new Map([
  ['AP-PC-2025-06-01-B-89', { awardAll: false, correctAnswers: ['B', 'D'] }],
]);

const jeeApril3Shift2Title = 'JEE Main 2025 - 3 April Shift 2 (Domestic)';
const jeeApril3Shift2QuestionId = '34757797';
const jeeApril3Shift2Overrides = new Map([
  [jeeApril3Shift2QuestionId, { awardAll: false, correctAnswers: ['38', '-38'] }],
]);
const jeeApril3Shift1Title = 'JEE Main 2025 - 3 April Shift 1 (Domestic)';
const jeeApril3Shift1DroppedId = '347577562';
const jeeApril3Shift1Overrides = new Map([
  [jeeApril3Shift1DroppedId, { awardAll: true, correctAnswers: ['A', 'B', 'C', 'D'] }],
]);
const jeeApril8Shift2Title = 'JEE Main 2025 - 8 April Shift 2 (Domestic)';
const jeeApril8Shift2QuestionId = '3475772542';
const jeeApril8Shift2Overrides = new Map([
  [jeeApril8Shift2QuestionId, { awardAll: false, correctAnswers: ['A', 'D'] }],
]);

const jeeJanuary28Shift1Title = 'JEE Main 2025 - 28 January Shift 1';
const jeeJanuary28Shift1QuestionId = '7364751565';
const jeeJanuary28Shift1Overrides = new Map([
  [jeeJanuary28Shift1QuestionId, { awardAll: false, correctAnswers: ['A', 'D'] }],
]);

const jee2026April4Shift1Title = 'JEE Main 2026 - 4 April Shift 1 (Domestic)';
const jee2026April4Shift1QuestionId = '695278261';
const jee2026April4Shift1Overrides = new Map([
  [jee2026April4Shift1QuestionId, { awardAll: true, correctAnswers: ['A', 'B', 'C', 'D'] }],
]);

const jee2026April5Shift1Title = 'JEE Main 2026 - 5 April Shift 1 (Domestic)';
const jee2026April5Shift1QuestionIds = new Map([[25, '695278325'], [72, '695278372']]);
const jee2026April5Shift1Overrides = new Map([
  ['695278325', { awardAll: false, acceptNonnegativeInteger: true, correctAnswers: [] }],
  ['695278372', { awardAll: false, correctAnswers: ['41', '42'] }],
]);

const jee2026April6Shift2Title = 'JEE Main 2026 - 6 April Shift 2 (Domestic)';
const jee2026April6Shift2QuestionId = '6911211245';
const jee2026April6Shift2Overrides = new Map([
  [jee2026April6Shift2QuestionId, { awardAll: false, correctAnswers: ['A', 'C'] }],
]);

const jee2026April8Shift2Title = 'JEE Main 2026 - 8 April Shift 2 (Domestic)';
const jee2026April8Shift2QuestionId = '691121560';
const jee2026April8Shift2Overrides = new Map([
  [jee2026April8Shift2QuestionId, { awardAll: false, correctAnswers: ['A', 'B'] }],
]);

const jeeBArchJan30Title = 'JEE Main 2025 - 30 January Shift 2 (B.Arch) - Objective Practice';
const jeeBArchJan30QuestionId = '6564451619';
const jeeBArchJan30Overrides = new Map([
  [jeeBArchJan30QuestionId, { awardAll: false, correctAnswers: ['A', 'D'] }],
]);

const jeeBPlanningApr9Title = 'JEE Main 2025 - 9 April Shift 1 (B.Planning Domestic)';
const jeeBPlanningApr9DroppedId = '3475772905';
const jeeBPlanningApr9Overrides = new Map([
  [jeeBPlanningApr9DroppedId, { awardAll: true, correctAnswers: ['A', 'B', 'C', 'D'] }],
]);

const jeeCombinedApr9Title = 'JEE Main 2025 - 9 April Shift 1 (B.Arch and B.Planning Domestic) - Objective Practice';
const jeeCombinedApr9DroppedId = '3475772072';
const jeeCombinedApr9Overrides = new Map([
  [jeeCombinedApr9DroppedId, { awardAll: true, correctAnswers: ['A', 'B', 'C', 'D'] }],
]);

const gateDA2024MarksToAllId = 'GATE-DA-2024-Q59';
const gateDA2024Overrides = new Map([
  [gateDA2024MarksToAllId, {awardAll: true, correctAnswers: []}],
]);

const gateCS2021Overrides = new Map([
  ['GATE-CS-2021-Q9', {
    correctAnswers: ['C', 'D']
  }],
  ['GATE-CS-2021-Q33', {
    correctAnswers: [],
    acceptedRanges: [
      {min: '819', max: '820', inclusive: true},
      {min: '205', max: '205', inclusive: true}
    ]
  }],
]);

const gateCS2021OverrideIds = new Map([
  [9, 'GATE-CS-2021-Q9'],
  [33, 'GATE-CS-2021-Q33']
]);

const gateCS2023Overrides = new Map([
  ['GATE-CS-2023-Q2', {awardAll: true, correctAnswers: []}],
  ['GATE-CS-2023-Q27', {correctAnswers: ['ACD', 'CD']}],
  ['GATE-CS-2023-Q30', {correctAnswers: ['2', '4']}],
]);
const gateCS2023OverrideIds = new Map([[2, 'GATE-CS-2023-Q2'], [27, 'GATE-CS-2023-Q27'], [30, 'GATE-CS-2023-Q30']]);

function normalizeQuestion(b, examId, halfMark = false, weightedBankMarks = false, officialOverrides, gate = false) {
  const officialKey = officialOverrides?.get(clean(b.sourceQuestionId));
  const officialScoring = officialKey?.awardAll ? 'award_all'
    : officialKey?.acceptedRanges ? 'accept_any_range'
    : officialKey?.acceptNonnegativeInteger ? 'accept_nonnegative_integer' : 'accept_any_listed';
  if (b.officialScoring !== undefined && (!officialKey ||
      b.officialScoring !== officialScoring ||
      JSON.stringify(b.officialCorrectAnswers) !== JSON.stringify(officialKey.correctAnswers))) {
    throw Object.assign(new Error('Question does not match the official scoring rule for this paper'), { status: 400 });
  }
  const numerical = b.question_type === 'NUMERICAL';
  const nat = gate && b.question_type === 'NAT';
  const msq = gate && b.question_type === 'MSQ';
  const hasOptions = !numerical && !nat;
  let gateKey;
  if (msq && Array.isArray(b.correctOptions) && b.correctOptions.every(option => /^[A-D]$/.test(option))) {
    const options = normalizeExamAnswer(b, b.correctOptions.join(''));
    if (options) gateKey = {correctOptions: [...options]};
  }
  if (nat && b.acceptedRange?.inclusive === true) {
    const min = normalizeExamAnswer(b, b.acceptedRange.min);
    const max = normalizeExamAnswer(b, b.acceptedRange.max);
    if (min !== null && max !== null && Number(min) <= Number(max)) {
      gateKey = {acceptedRange: {min, max, inclusive: true}};
    }
  }
  const opts = !hasOptions ? [] : Array.isArray(b.options)
    ? b.options
    : [b.option_a, b.option_b, b.option_c, b.option_d];

  const options = opts.map(clean);

  const raw = clean(numerical ? (b.correct_answer ?? b.answer ?? b.correctAnswer) : (b.correct_answer || b.answer || b.correctAnswer)).toUpperCase();

  const answer = numerical ? normalizeExamAnswer({question_type:'NUMERICAL'}, raw) : /^[A-D]$/.test(raw)
    ? raw
    : /^[0-3]$/.test(raw) ? 'ABCD'[Number(raw)] : '';

  const imagePaths = Array.isArray(b.questionImages)
    ? b.questionImages
    : [b.local_image_file || b.diagram_file].filter(Boolean);

  const questionImages = imagePaths
    .map(questionImagePath)
    .filter(Boolean);

  const optionImages = Array.from({ length: 4 }, (_, i) => {
    const rawImages = Array.isArray(b.optionImages?.[i])
      ? b.optionImages[i]
      : [b.option_image_files?.['ABCD'[i]]].filter(Boolean);

    return rawImages.map(questionImagePath).filter(Boolean);
  });

  const marks = b.marks === undefined ||
    b.marks === null || b.marks === ''
      ? 1
      : Number(b.marks);

  if (
    !clean(b.question) ||
    (hasOptions && (options.length !== 4 || options.some((x, i) => !x && !optionImages[i].length))) ||
    ((nat || msq) ? (!gateKey && !officialKey) : (!answer && !officialKey))
  ) {
    throw Object.assign(
      new Error('Each question needs text and a valid answer: four options with A/B/C/D, or NUMERICAL with an integer'),
      { status: 400 }
    );
  }

  const validWholeMarks = Number.isInteger(marks) && marks >= 1 && marks <= 100;
  const validBankMarks = weightedBankMarks && (marks === 0.5 || marks === 1.25);
  if (!validWholeMarks && !(halfMark && marks === 0.5) && !validBankMarks) {
    throw Object.assign(
      new Error(weightedBankMarks
        ? 'Question marks must be 0.5, 1.25 or a whole number from 1 to 100'
        : halfMark ? 'Question marks must be 0.5 or a whole number from 1 to 100'
        : 'Question marks must be a whole number from 1 to 100'),
      { status: 400 }
    );
  }

  if (
    imagePaths.length !== questionImages.length ||
    optionImages.some((images, i) => {
      const rawImages = Array.isArray(b.optionImages?.[i])
        ? b.optionImages[i]
        : [b.option_image_files?.['ABCD'[i]]].filter(Boolean);

      return rawImages.length !== images.length;
    })
  ) {
    throw Object.assign(
      new Error('Image URLs must be local /assets/... image paths'),
      { status: 400 }
    );
  }

  return {
    id: id(),
    exam_id: examId,
    question: clean(b.question),
    ...(clean(b.topicHeading) && {topicHeading: clean(b.topicHeading)}),
    ...(clean(b.sectionHeading) && {sectionHeading: clean(b.sectionHeading)}),
    topicHeadingTranslations: normalizeHeadingTranslations(b.topicHeadingTranslations),
    sectionHeadingTranslations: normalizeHeadingTranslations(b.sectionHeadingTranslations),
    options,
    ...(gate ? {question_type:b.question_type, ...gateKey} : numerical ? {question_type:'NUMERICAL'} : {}),
    questionTranslations: Object.fromEntries(['en','te','hi'].filter(k => typeof (b.questionTranslations?.[k] ?? (k === 'en' ? b.question : b['question_' + k])) === 'string' && (b.questionTranslations?.[k] ?? (k === 'en' ? b.question : b['question_' + k])).trim()).map(k => [k, clean(b.questionTranslations?.[k] ?? (k === 'en' ? b.question : b['question_' + k]))])),
    optionTranslations: Object.fromEntries(['en','te','hi'].map(k => [k, b.optionTranslations?.[k] ?? (k === 'en' ? options : ['a','b','c','d'].map(letter => b['option_' + letter + '_' + k]))]).filter(([k,v]) => Array.isArray(v) && v.length === 4 && v.every(x => typeof x === 'string' && x.trim())).map(([k,v]) => [k, v.map(clean)])),
    correct_answer: officialKey || nat || msq ? null : answer,
    ...(officialKey && { officialKey, sourceQuestionId: clean(b.sourceQuestionId) }),
    explanation: typeof b.explanation === 'string' ? b.explanation.trim() : '',
    ...(typeof (b.explanationTe ?? b.explanation_te) === 'string' &&
      clean(b.explanationTe ?? b.explanation_te) && {explanationTe: clean(b.explanationTe ?? b.explanation_te)}),
    marks: halfMark ? 0.5 : marks,
    questionImages,
    optionImages,
    created_at: new Date()
  };
}
async function insertQuestions(examId,items,{replaceExisting=false,translationsOnly=false,saMathRevision}={}){const e=await c('exams').findOne({id:examId});if(!e)throw Object.assign(new Error('Exam not found'),{status:404});if(!Array.isArray(items)||!items.length||items.length>1000)throw Object.assign(new Error('Provide 1-1000 questions'),{status:400});const expandSaMath=saMathRevision!==undefined;
if(expandSaMath){
  if(!saMathExpansionIds.has(e.id)||e.is_archived||e.question_count!==40||e.total_marks!==40||
    (e.question_revision??0)!==saMathRevision){
    throw Object.assign(new Error('Original 40-question SA Maths exam or revision does not match'),{status:409});
  }
  if(items.length!==160||items.some((q,i)=>q?.marks!==0.5||q.sectionHeading!==saMathSectionOrder[i]||
    (q.question_type!==undefined&&q.question_type!=='MCQ'))||
    new Set(items.map(q=>clean(q.question))).size!==160){
    throw Object.assign(new Error('Expected 160 distinct half-mark MCQs in SA Maths section order'),{status:400});
  }
}
const examLanguages=expandSaMath
  ? [...new Set([...(e.required_languages||['en']),'en','te'])]
  : (e.required_languages||['en']);
const requiredBatchLanguages=['te','hi'].filter(lang=>
  examLanguages.includes(lang) ||
  items.some(q=>
    Boolean(q.questionTranslations?.[lang] ?? q['question_'+lang]) ||
    Boolean(q.optionTranslations?.[lang]) ||
    ['a','b','c','d'].some(letter=>
      Boolean(q['option_'+letter+'_'+lang])
    )
  )
);
const examTitle = clean(e.title);
const isGatePaper = isSupportedGatePaper(e.type);
if (isGatePaper) {
  if (items.length !== 65 || Number(e.total_marks) !== 100 || Number(e.duration) !== 180 || translationsOnly) {
    throw Object.assign(new Error('GATE requires the complete 65-question paper, 180 minutes and 100 marks'), {status:400});
  }
  items.forEach((q, index) => {
    const n = index + 1;
    const isCS1 = e.type === 'gate cs 2026 set 1';
    const isCS2 = e.type === 'gate cs 2026 set 2';
    const isCS2025 = e.type === 'gate cs 2025 set 1';
    const isCS2025Set2 = e.type === 'gate cs 2025 set 2';
    const isCS2024 = e.type === 'gate cs 2024 set 1';
    const isCS2024Set2 = e.type === 'gate cs 2024 set 2';
    const isCS2023 = e.type === 'gate cs 2023';
    const isCS2022 = e.type === 'gate cs 2022';
    const isCS2021 = e.type === 'gate cs 2021';
    const isCS = isCS2021 || isCS2022 || isCS2023 || isCS2024Set2 || isCS2024 || isCS1 || isCS2 || isCS2025 || isCS2025Set2;
    const section = n <= 10 ? 'GA' : (isCS2021 || isCS2022 || isCS2023) ? 'CS' : (isCS2 || isCS2025Set2 || isCS2024Set2) ? 'CS-2' : isCS ? 'CS-1' : 'DA';
    const sectionHeading = section === 'GA' ? 'General Aptitude'
      : isCS ? 'Computer Science & Information Technology' : 'Data Science & Artificial Intelligence';
    const marks = n <= 5 || (n >= 11 && n <= 35) ? 1 : 2;
    const ranges = isCS2021 ? [21, 26, 50, 58] : isCS2022 ? [23, 28, 46, 56] : isCS2023 ? [22, 30, 49, 56] : isCS2024Set2 ? [23, 34, 46, 53] : isCS2024 ? [22, 32, 44, 54] : isCS2025Set2 ? [27, 32, 42, 55] : isCS2025 ? [21, 29, 46, 51] : isCS2 ? [25, 30, 47, 53] : isCS1 ? [19, 32, 46, 57] : e.type === 'gate da 2024' ? [28, 30, 46, 56]
      : e.type === 'gate da 2025' ? [24, 31, 48, 59] : [23, 29, 47, 55];
    const [msqOne, natOne, msqTwo, natTwo] = ranges;
    const type = (n >= msqOne && n < natOne) || (n >= msqTwo && n < natTwo) ? 'MSQ'
      : (n >= natOne && n <= 35) || n >= natTwo ? 'NAT' : 'MCQ';
    if (!q || q.questionNumber !== n || q.section !== section ||
        q.sectionHeading !== sectionHeading ||
        q.marks !== marks || q.question_type !== type) {
      throw Object.assign(new Error('Invalid GATE number, section, marks or type at question '+n), {status:400});
    }
  });
}
const june18Shift2 = examTitle === june18Shift2Title;
const officialOverrides = e.type === 'gate cs 2021' ? gateCS2021Overrides
  : e.type === 'gate cs 2023' ? gateCS2023Overrides
  : e.type === 'gate da 2024' ? gateDA2024Overrides
  : june18Shift2 ? june18Shift2Overrides
  : examTitle === constableBookletBTitle ? constableBookletBOverrides
  : examTitle === jeeApril3Shift2Title && e.type === 'jee main' ? jeeApril3Shift2Overrides
  : examTitle === jeeApril3Shift1Title && e.type === 'jee main' ? jeeApril3Shift1Overrides
  : examTitle === jeeApril8Shift2Title && e.type === 'jee main' ? jeeApril8Shift2Overrides
  : examTitle === jeeJanuary28Shift1Title && e.type === 'jee main' ? jeeJanuary28Shift1Overrides
  : examTitle === jee2026April4Shift1Title && e.type === 'jee main' ? jee2026April4Shift1Overrides
  : examTitle === jee2026April5Shift1Title && e.type === 'jee main' ? jee2026April5Shift1Overrides
  : examTitle === jee2026April6Shift2Title && e.type === 'jee main' ? jee2026April6Shift2Overrides
  : examTitle === jee2026April8Shift2Title && e.type === 'jee main' ? jee2026April8Shift2Overrides
  : examTitle === jeeBArchJan30Title && e.type === 'jee main' ? jeeBArchJan30Overrides
  : examTitle === jeeBPlanningApr9Title && e.type === 'jee main' ? jeeBPlanningApr9Overrides
  : examTitle === jeeCombinedApr9Title && e.type === 'jee main' ? jeeCombinedApr9Overrides : undefined;
const halfMark=june18Shift2 || clean(e.title) === 'AP DSC PGT Zoology 2018 - 30 December Shift 1' ||
  isSaMathematicsMock2027(e) || expandSaMath || (saMathExpansionIds.has(e.id)&&e.sa_math_full_length===true) ||
  isDscSocialGrandMock(e) || e.title === 'AP DSC SGT 2025 - 19 June Shift 1' ||
  e.title === 'AP DSC SGT 2025 - 19 June Shift 2 (Telugu Medium)' ||
  e.title === 'AP DSC SGT 2025 - 13 June Shift 2 (Telugu Medium)' ||
  e.title === 'AP DSC SGT 2025 - 18 June Shift 1 (Telugu Medium)' ||
  e.title === 'AP DSC SGT SP Telugu 2025 - 19 June Shift 2' ||
  e.title === 'AP DSC SGT SP Telugu HH 2025 - 19 June Shift 2' ||
  /^AP DSC SGT 2026 New Mock Test (?:[1-9]|10)$/.test(e.title);
const weightedBankMarks=/^ibps rrb officer scale (?:ii|iii) single$/.test(e.type);
const qs=items.map((q,index)=>{
  if (officialOverrides === gateCS2021Overrides) {
    const expectedId = gateCS2021OverrideIds.get(index + 1);
    const expectedKey = gateCS2021Overrides.get(expectedId);
    if (expectedId ? (
        q.sourceQuestionId !== expectedId ||
        q.officialScoring !== (index === 32
          ? 'accept_any_range' : 'accept_any_listed') ||
        JSON.stringify(q.officialCorrectAnswers) !==
          JSON.stringify(expectedKey.correctAnswers) ||
        JSON.stringify(q.acceptedRanges) !==
          JSON.stringify(expectedKey.acceptedRanges) ||
        q.correctOptions !== undefined ||
        q.acceptedRange !== undefined
      ) : (
        q.sourceQuestionId !== undefined ||
        q.officialScoring !== undefined ||
        q.officialCorrectAnswers !== undefined ||
        q.acceptedRanges !== undefined
      )) {
      throw Object.assign(
        new Error('GATE CS 2021 final key mismatch at question '+(index+1)),
        {status:400}
      );
    }
  }
  if (officialOverrides === gateCS2023Overrides) {
    const expectedId = gateCS2023OverrideIds.get(index + 1);
    if (expectedId ? q.sourceQuestionId !== expectedId ||
        q.officialScoring !== (index === 1 ? 'award_all' : 'accept_any_listed') ||
        q.correctOptions !== undefined || q.acceptedRange !== undefined
      : gateCS2023Overrides.has(q.sourceQuestionId) || q.officialScoring !== undefined) {
      throw Object.assign(new Error('GATE CS 2023 final key mismatch at question '+(index+1)), {status:400});
    }
  }
  if (officialOverrides === gateDA2024Overrides &&
      (index === 58 || clean(q.sourceQuestionId) === gateDA2024MarksToAllId || q.officialScoring !== undefined) &&
      (index !== 58 || clean(q.sourceQuestionId) !== gateDA2024MarksToAllId || q.officialScoring !== 'award_all')) {
    throw Object.assign(new Error('GATE DA 2024 final key requires Marks To All for Q59'), {status:400});
  }
  if (officialOverrides === jeeCombinedApr9Overrides &&
      (index === 88 || clean(q.sourceQuestionId) === jeeCombinedApr9DroppedId || q.officialScoring !== undefined) &&
      (index !== 88 || Number(q.questionNumber) !== 89 || clean(q.sourceQuestionId) !== jeeCombinedApr9DroppedId || q.question_type === 'NUMERICAL')) {
    throw Object.assign(new Error('The combined 9 April Shift 1 key requires MCQ 89 with NTA ID 3475772072'), {status:400});
  }
  if (officialOverrides === jeeBPlanningApr9Overrides &&
      (index === 88 || clean(q.sourceQuestionId) === jeeBPlanningApr9DroppedId || q.officialScoring !== undefined) &&
      (index !== 88 || Number(q.questionNumber) !== 89 || clean(q.sourceQuestionId) !== jeeBPlanningApr9DroppedId || q.question_type === 'NUMERICAL')) {
    throw Object.assign(new Error('The B.Planning 9 April Shift 1 key requires MCQ 89 with NTA ID 3475772905'), {status:400});
  }
  if (officialOverrides === jeeBArchJan30Overrides &&
      (index === 39 || clean(q.sourceQuestionId) === jeeBArchJan30QuestionId || q.officialScoring !== undefined) &&
      (index !== 39 || Number(q.questionNumber) !== 40 || clean(q.sourceQuestionId) !== jeeBArchJan30QuestionId || q.question_type === 'NUMERICAL')) {
    throw Object.assign(new Error('The B.Arch 30 January Shift 2 key requires MCQ 40 with NTA ID 6564451619'), {status:400});
  }
  if (officialOverrides === jee2026April8Shift2Overrides &&
      (index === 34 || clean(q.sourceQuestionId) === jee2026April8Shift2QuestionId || q.officialScoring !== undefined) &&
      (index !== 34 || Number(q.questionNumber) !== 35 || clean(q.sourceQuestionId) !== jee2026April8Shift2QuestionId || q.question_type === 'NUMERICAL')) {
    throw Object.assign(new Error('The 2026 8 April Shift 2 official rule requires MCQ 35 with NTA ID 691121560'), {status:400});
  }
  if (officialOverrides === jee2026April6Shift2Overrides &&
      (index === 44 || clean(q.sourceQuestionId) === jee2026April6Shift2QuestionId || q.officialScoring !== undefined) &&
      (index !== 44 || Number(q.questionNumber) !== 45 || clean(q.sourceQuestionId) !== jee2026April6Shift2QuestionId || q.question_type === 'NUMERICAL')) {
    throw Object.assign(new Error('The 2026 6 April Shift 2 official rule requires MCQ 45 with NTA ID 6911211245'), {status:400});
  }
  if (officialOverrides === jee2026April5Shift1Overrides) {
    const expectedId = jee2026April5Shift1QuestionIds.get(index + 1);
    const sourceId = clean(q.sourceQuestionId);
    if ((expectedId || officialOverrides.has(sourceId) || q.officialScoring !== undefined) &&
        (!expectedId || sourceId !== expectedId || Number(q.questionNumber) !== index + 1 || q.question_type !== 'NUMERICAL')) {
      throw Object.assign(new Error('The 2026 5 April Shift 1 official rules require numerical questions 25 and 72 with their NTA IDs'), {status:400});
    }
  }
  if (officialOverrides === jee2026April4Shift1Overrides &&
      (index === 35 || clean(q.sourceQuestionId) === jee2026April4Shift1QuestionId || q.officialScoring !== undefined) &&
      (index !== 35 || Number(q.questionNumber) !== 36 || clean(q.sourceQuestionId) !== jee2026April4Shift1QuestionId || q.question_type === 'NUMERICAL')) {
    throw Object.assign(new Error('The 2026 4 April Shift 1 official rule requires MCQ 36 with NTA ID 695278261'), {status:400});
  }
  if (officialOverrides === jeeJanuary28Shift1Overrides &&
      (index === 64 || clean(q.sourceQuestionId) === jeeJanuary28Shift1QuestionId || q.officialScoring !== undefined) &&
      (index !== 64 || Number(q.questionNumber) !== 65 || clean(q.sourceQuestionId) !== jeeJanuary28Shift1QuestionId || q.question_type === 'NUMERICAL')) {
    throw Object.assign(new Error('The 28 January Shift 1 official rule requires MCQ 65 with NTA ID 7364751565'), {status:400});
  }
  if (officialOverrides === jeeApril8Shift2Overrides &&
      (index === 54 || clean(q.sourceQuestionId) === jeeApril8Shift2QuestionId || q.officialScoring !== undefined) &&
      (index !== 54 || Number(q.questionNumber) !== 55 || clean(q.sourceQuestionId) !== jeeApril8Shift2QuestionId || q.question_type === 'NUMERICAL')) {
    throw Object.assign(new Error('The 8 April Shift 2 official rule requires MCQ 55 with NTA ID 3475772542'), {status:400});
  }
  if (officialOverrides === jeeApril3Shift1Overrides &&
      (index === 36 || clean(q.sourceQuestionId) === jeeApril3Shift1DroppedId || q.officialScoring !== undefined) &&
      (index !== 36 || Number(q.questionNumber) !== 37 || clean(q.sourceQuestionId) !== jeeApril3Shift1DroppedId || q.question_type === 'NUMERICAL')) {
    throw Object.assign(new Error('The 3 April Shift 1 official rule requires MCQ 37 with NTA ID 347577562'), {status:400});
  }
  if (officialOverrides === jeeApril3Shift2Overrides &&
      (index === 21 || clean(q.sourceQuestionId) === jeeApril3Shift2QuestionId || q.officialScoring !== undefined) &&
      (index !== 21 || Number(q.questionNumber) !== 22 || clean(q.sourceQuestionId) !== jeeApril3Shift2QuestionId || q.question_type !== 'NUMERICAL')) {
    throw Object.assign(new Error('The 3 April Shift 2 official rule requires numerical question 22 with NTA ID 34757797'), {status:400});
  }
  if (officialOverrides === constableBookletBOverrides &&
      (clean(q.sourceQuestionId) === 'AP-PC-2025-06-01-B-89' || q.officialScoring !== undefined) &&
      (index !== 88 || Number(q.questionNumber) !== 89 || clean(q.sourceQuestionId) !== 'AP-PC-2025-06-01-B-89')) {
    throw Object.assign(new Error('The Booklet B official scoring rule applies only to question 89'), {status:400});
  }
  if(q.question_type === 'NUMERICAL' && e.type !== 'jee main') throw Object.assign(new Error('Numerical questions require exam type jee main'),{status:400});
  const normalized=normalizeQuestion(q,examId,halfMark,weightedBankMarks,officialOverrides,isGatePaper);
  if(isGateDa(e))Object.assign(normalized,daStudyFields(q));
  if(e.type === 'jee main' && normalized.marks !== 4) throw Object.assign(new Error('JEE Main questions require marks: 4'),{status:400});

  for(const lang of ['te','hi']){
    const questionText=q.questionTranslations?.[lang] ?? q['question_'+lang];

    const optionTexts=q.optionTranslations?.[lang] ??
      ['a','b','c','d'].map(letter=>q['option_'+letter+'_'+lang]);

    const hasQuestion=typeof questionText==='string' && questionText.trim();

    const hasOptions=Array.isArray(optionTexts) &&
      optionTexts.length===4 &&
      optionTexts.every(x=>typeof x==='string' && x.trim());

    const requiresTranslation = officialOverrides === constableBookletBOverrides
      ? examLanguages.includes(lang)
      : requiredBatchLanguages.includes(lang);
    if((requiresTranslation || hasQuestion || hasOptions) &&
      (!hasQuestion || !normalized.questionTranslations?.[lang] ||
       (normalized.question_type !== 'NUMERICAL' && (!hasOptions ||
       !Array.isArray(normalized.optionTranslations?.[lang]) ||
       normalized.optionTranslations[lang].length!==4 ||
       normalized.optionTranslations[lang].some(x=>typeof x!=='string' || !x.trim()))))){
      throw Object.assign(
        new Error('Question '+(index+1)+': '+lang+' translations incomplete'),
        {status:400}
      );
    }
  }

  return normalized;
});
const session=mongo.startSession();

try{
  await session.withTransaction(async()=>{
    const questionsCollection=c('questions');

    if (translationsOnly) {
      if (!requiredBatchLanguages.length) {
        throw Object.assign(new Error('Provide Telugu or Hindi translations'), {status:400});
      }
      const updated = await c('exams').updateOne(
        {id:examId}, {$set:{translations_updated_at:new Date()}}, {session}
      );
      if (!updated.matchedCount) throw Object.assign(new Error('Exam not found'), {status:404});

      const existing = await questionsCollection.find({exam_id:examId}, {session}).toArray();
      const byQuestion = new Map(existing.map(q=>[q.question,q]));
      if (existing.length !== qs.length || byQuestion.size !== existing.length ||
          new Set(qs.map(q=>q.question)).size !== qs.length) {
        throw Object.assign(new Error('Translation update must match the entire existing paper'), {status:409});
      }
      const operations = qs.map(q=>{
        const stored = byQuestion.get(q.question);
        if (!stored || JSON.stringify(stored.options) !== JSON.stringify(q.options) ||
            (stored.question_type || 'MCQ') !== (q.question_type || 'MCQ') || stored.correct_answer !== q.correct_answer || Number(stored.marks || 1) !== q.marks ||
            JSON.stringify(stored.officialKey) !== JSON.stringify(q.officialKey) ||
            clean(stored.sectionHeading) !== clean(q.sectionHeading)) {
          throw Object.assign(new Error('Translation update cannot change the English questions, answers, marks, or sections'), {status:409});
        }
        const fields = {
          questionTranslations:{...stored.questionTranslations,...q.questionTranslations},
          optionTranslations:{...stored.optionTranslations,...q.optionTranslations},
        };
        if (q.sectionHeadingTranslations) {
          fields.sectionHeadingTranslations = {...stored.sectionHeadingTranslations,...q.sectionHeadingTranslations};
        }
        return {updateOne:{filter:{_id:stored._id,exam_id:examId},update:{$set:fields}}};
      });
      const result = await questionsCollection.bulkWrite(operations, {session});
      if (result.matchedCount !== qs.length) throw new Error('Translation update did not match every question');
      return;
    }

    if (isGatePaper && !replaceExisting) {
      // Claim the empty exam inside the transaction to reject duplicate paper uploads.
      const claimed = await c('exams').updateOne({id:examId,question_count:0}, {$set:{question_count:qs.length}}, {session});
      if (!claimed.matchedCount || await questionsCollection.findOne({exam_id:examId}, {session,projection:{_id:1}})) {
        throw Object.assign(new Error('GATE paper already has questions. Use Replace Questions.'), {status:409});
      }
    }
    if (replaceExisting) {
      const match=expandSaMath
        ? {id:examId,question_count:40,total_marks:40,is_archived:{$ne:true},
           question_revision:saMathRevision===0?{$in:[0,null]}:saMathRevision}
        : {id:examId};
      const updated = await c('exams').updateOne(match, {
        $set:{question_count:qs.length,...(expandSaMath&&{
          duration:150,total_marks:80,required_languages:examLanguages,sa_math_full_length:true
        })},
        $inc:{question_revision:1}
      }, {session});
      if(!updated.matchedCount)throw Object.assign(
        new Error(expandSaMath?'Original paper changed. Refresh before retrying.':'Exam not found'),
        {status:expandSaMath?409:404});
      const active = await c('sessions').findOne({
        exam_id:examId, status:'active', expires_at:{$gte:new Date(Date.now()-60000)}
      }, {session, projection:{_id:1}});
      if (active) throw Object.assign(new Error('An exam attempt is still active. Wait for it to finish before replacing questions.'), {status:409});
      await questionsCollection.deleteMany({exam_id:examId}, {session});
    }

    const inserted=await questionsCollection.insertMany(qs,{
      session
    });

    const insertedIds=Object.values(inserted.insertedIds);

    const saved=await questionsCollection.find(
      {_id:{$in:insertedIds}},
      {session}
    ).toArray();

    if(saved.length!==qs.length){
      throw new Error('Post-upload verification failed: question count mismatch');
    }

    const savedById=new Map(saved.map(q=>[q.id,q]));

    for(const expected of qs){
      const actual=savedById.get(expected.id);

      if(!actual){
        throw new Error('Post-upload verification failed: missing question');
      }

      for(const lang of Object.keys(expected.questionTranslations||{})){
        if(actual.questionTranslations?.[lang]!==expected.questionTranslations[lang]){
          throw new Error('Post-upload verification failed: '+lang+' question translation mismatch');
        }
      }

      for(const lang of Object.keys(expected.optionTranslations||{})){
        if(JSON.stringify(actual.optionTranslations?.[lang])!==
           JSON.stringify(expected.optionTranslations[lang])){
          throw new Error('Post-upload verification failed: '+lang+' options mismatch');
        }
      }
    }

    if (!replaceExisting && !isGatePaper) {
      const updated=await c('exams').updateOne(
        {id:examId},
        {$inc:{question_count:qs.length}},
        {session}
      );
      if(updated.matchedCount!==1){
        throw new Error('Post-upload verification failed: exam not found');
      }
    }
  });

  return qs.length;
}finally{
  await session.endSession();
}}
app.post('/api/admin/add-questions',auth,admin,asyncRoute(async(req,res)=>{const count=await insertQuestions(clean(req.body.exam_id),[req.body]);res.json({success:true,count});}));
app.post('/api/admin/bulk-questions',auth,admin,asyncRoute(async(req,res)=>{let items;try{items=JSON.parse(req.body.bulk_text||'');}catch{return err(res,400,'Bulk questions must be a JSON array');}const count=await insertQuestions(clean(req.body.exam_id),items);res.json({success:true,message:`${count} questions added`,count});}));
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:2*1024*1024},fileFilter:(req,file,cb)=>cb(null,file.mimetype==='application/json'||file.originalname.toLowerCase().endsWith('.json'))});
app.post('/api/admin/upload-questions',auth,admin,upload.single('file'),asyncRoute(async(req,res)=>{if(!req.file)return err(res,400,'JSON file required');let items;try{items=JSON.parse(req.file.buffer.toString('utf8'));}catch{return err(res,400,'Invalid JSON file');}const replaceExisting=req.body.mode==='replace';const examId=clean(req.body.exam_id);if(replaceExisting&&examId===LEGACY_FREE_EXAM_ID)return err(res,409,'Legacy free exam is protected');const count=await insertQuestions(examId,Array.isArray(items) ? items : items?.questions,{replaceExisting});res.json({success:true,message:count+(replaceExisting?' questions replaced':' questions uploaded'),count});}));
app.post('/api/admin/exams/:id/sa-math-full-length',auth,admin,upload.single('file'),asyncRoute(async(req,res)=>{
  if(!req.file||!/^\d+$/.test(req.body?.revision||''))return err(res,400,'JSON file and current revision required');
  const revision=Number(req.body.revision);
  if(!Number.isSafeInteger(revision))return err(res,400,'Invalid revision');
  let payload;
  try{payload=JSON.parse(req.file.buffer.toString('utf8'));}catch{return err(res,400,'Invalid JSON file');}
  if(payload?.exam?.existingExamId!==req.params.id||payload?.qa?.status!=='verified'){
    return err(res,400,'A verified full-length JSON for this exam is required');
  }
  const count=await insertQuestions(req.params.id,payload.questions,{replaceExisting:true,saMathRevision:revision});
  res.json({success:true,count,duration:150,total_marks:80});
}));
app.post('/api/admin/question-translations',auth,admin,upload.single('file'),asyncRoute(async(req,res)=>{
  if(!req.file)return err(res,400,'JSON file required');
  let items;
  try{items=JSON.parse(req.file.buffer.toString('utf8'));}
  catch{return err(res,400,'Invalid JSON file');}
  const count=await insertQuestions(clean(req.body.exam_id),items,{translationsOnly:true});
  res.json({success:true,count});
}));
app.get('/api/admin/questions-template',auth,admin,(req,res)=>{res.attachment('question-upload-template.json').json([{question:'Sample question?',option_a:'First',option_b:'Second',option_c:'Third',option_d:'Fourth',correct_answer:'A'}]);});
app.patch('/api/admin/gate-da-q6-image', auth, admin, asyncRoute(async (req, res) => {
  const examId = '3c23d492-cfdf-4bd8-8cd7-c3d25928ef85';
  const imagePath = '/assets/gate2025-da/2025DAGA06.jpg';

  const filter = {
    exam_id: examId,
    question: {
      $regex: '^Column-I has statements made by Shanthala'
    }
  };

  const questions = await c('questions')
    .find(filter)
    .limit(2)
    .toArray();

  if (questions.length !== 1) {
    return err(res, 409, 'Expected exactly one Q6 question');
  }

  const result = await c('questions').updateOne(
    { _id: questions[0]._id },
    { $set: { questionImages: [imagePath] } }
  );

  res.json({
    success: true,
    matched: result.matchedCount,
    modified: result.modifiedCount,
    questionImages: [imagePath]
  });
}));
const paidKey=(type,mock)=>({exam_type:clean(type).toLowerCase(),mock:clean(mock)});
async function paid(u,type,mock){
  if(!u)return false;
  const key=paidKey(type,mock);
  if(bundlePayment(key))return Boolean((await approvedBundle(u))?.bundle_exam_ids?.length);
  if(await c('payments').findOne({user_id:uid(u),...key,status:'paid'},{projection:{_id:1}}))return true;
  const examId=key.mock.startsWith(gatePaymentPrefix)?key.mock.slice(gatePaymentPrefix.length):null;
  return Boolean(examId&&gateDaBundle.ids.includes(examId)&&(await approvedBundle(u))?.bundle_exam_ids?.includes(examId));
}
const previousRrbPaper=(examId,session)=>c('rrb_ntpc_previous_papers').findOne({_id:examId},{session});
const usesPreviousRrbPaper=(exam,attempt)=>Boolean(exam?.ntpc_cbt1_published_at&&attempt?.created_at
  &&attempt.created_at<exam.ntpc_cbt1_published_at);
async function readExamPaper(exam,attempt,projection){
  if(exam.interview_practice_published_at&&attempt?.created_at<exam.interview_practice_published_at){
    const snapshot=await c('software_interview_previous_papers').findOne({_id:exam.id});
    if(!snapshot)throw new Error('Previous interview practice paper unavailable');
    return snapshot;
  }
  if(usesPreviousRrbPaper(exam,attempt)){
    const snapshot=await previousRrbPaper(exam.id);
    if(!snapshot)throw new Error('Previous exam paper unavailable');
    return snapshot;
  }
  if(exam.interview_sample_published_at&&attempt?.created_at<exam.interview_sample_published_at){
    const snapshot=await c('software_interview_previous_papers').findOne({_id:exam.id+':pre-sample'});
    if(!snapshot)throw new Error('Previous interview practice paper unavailable');
    return snapshot;
  }
  const beforeCutover=/^RRB NTPC \(CEN 08\/2026\) [–-] CBT Mock Test (?:0?[1-9]|10)$/.test(exam.title);
  const filter={exam_id:exam.id,...(beforeCutover?{paper_format:{$ne:'ntpc-cbt1'}}:{})};
  const questions=await c('questions').find(filter,{projection}).sort({created_at:1,_id:1}).limit(1000).toArray();
  // A reader may have loaded the old exam just before publication committed.
  if(beforeCutover&&!questions.length){
    const snapshot=await previousRrbPaper(exam.id);
    if(snapshot)return snapshot;
  }
  if(isDscSocialGrandMock(exam))return {exam,questions:questions.map(q=>({...q,marks:0.5}))};
  return {exam,questions};
}
const syllabusLabels={
  'GK & Current Affairs':{te:'సాధారణ జ్ఞానం & వర్తమాన వ్యవహారాలు',hi:'सामान्य ज्ञान और समसामयिकी'},
  'Perspectives in Education':{te:'విద్యా దృక్పథాలు',hi:'शिक्षा के परिप्रेक्ष्य'},
  'Educational Psychology':{te:'విద్యా మనోవిజ్ఞానశాస్త్రం',hi:'शैक्षिक मनोविज्ञान'},
  'Telugu Content':{te:'తెలుగు విషయవస్తువు',hi:'तेलुगु विषयवस्तु'},
  'Telugu Methodology':{te:'తెలుగు బోధనా పద్ధతులు',hi:'तेलुगु शिक्षण विधियाँ'},
  'Mathematics':{te:'గణితం',hi:'गणित'},
  'English':{te:'ఆంగ్లం',hi:'अंग्रेज़ी'},
  'Telugu':{te:'తెలుగు',hi:'तेलुगु'},
  'Science':{te:'విజ్ఞానశాస్త్రం',hi:'विज्ञान'},
  'Social Studies':{te:'సాంఘిక శాస్త్రం',hi:'सामाजिक अध्ययन'},
  'General Aptitude':{te:'సాధారణ సామర్థ్యం',hi:'सामान्य अभिक्षमता'},
  'General Awareness':{te:'సాధారణ అవగాహన',hi:'सामान्य जागरूकता'},
  'General Intelligence and Reasoning':{te:'సాధారణ మేధస్సు మరియు తార్కిక శక్తి',hi:'सामान्य बुद्धिमत्ता और तर्कशक्ति'},
  'Exam content':{te:'పరీక్ష విషయవస్తువు',hi:'परीक्षा विषयवस्तु'},
  'History and Culture':{te:'చరిత్ర మరియు సంస్కృతి',hi:'इतिहास और संस्कृति'},
  'Indian History':{te:'భారతదేశ చరిత్ర',hi:'भारतीय इतिहास'},
  'Geography':{te:'భూగోళశాస్త్రం',hi:'भूगोल'},
  'Indian Society':{te:'భారతీయ సమాజం',hi:'भारतीय समाज'},
  'Current Affairs':{te:'వర్తమాన వ్యవహారాలు',hi:'समसामयिकी'},
  'Mental Ability':{te:'మానసిక సామర్థ్యం',hi:'मानसिक क्षमता'},
  'General Studies':{te:'జనరల్ స్టడీస్',hi:'सामान्य अध्ययन'},
  'General Science':{te:'సాధారణ విజ్ఞానశాస్త్రం',hi:'सामान्य विज्ञान'},
  'Science and Technology':{te:'విజ్ఞానశాస్త్రం మరియు సాంకేతికత',hi:'विज्ञान और प्रौद्योगिकी'},
  'Indian Polity':{te:'భారత రాజకీయ వ్యవస్థ',hi:'भारतीय राजव्यवस्था'},
  'Economy':{te:'ఆర్థిక వ్యవస్థ',hi:'अर्थव्यवस्था'},
  'Reasoning':{te:'తార్కిక సామర్థ్యం',hi:'तर्कशक्ति'},
  'Quantitative Aptitude':{te:'పరిమాణాత్మక సామర్థ్యం',hi:'संख्यात्मक अभिक्षमता'},
  'Numerical Ability':{te:'సంఖ్యాత్మక సామర్థ్యం',hi:'संख्यात्मक क्षमता'},
  'Arithmetic (SSC standard)':{te:'అంకగణితం (SSC స్థాయి)',hi:'अंकगणित (SSC स्तर)'},
  'Reasoning and Mental Ability':{te:'తార్కిక మరియు మానసిక సామర్థ్యం',hi:'तर्कशक्ति और मानसिक क्षमता'},
  'General Mental and Psychological Abilities':{te:'సాధారణ మానసిక మరియు మనోవైజ్ఞానిక సామర్థ్యాలు',hi:'सामान्य मानसिक और मनोवैज्ञानिक क्षमताएँ'},
  'Basic Science and Mathematics':{te:'ప్రాథమిక విజ్ఞానశాస్త్రం మరియు గణితం',hi:'बुनियादी विज्ञान और गणित'},
  'Data Analysis and Interpretation':{te:'దత్తాంశ విశ్లేషణ మరియు వ్యాఖ్యానం',hi:'डेटा विश्लेषण और व्याख्या'},
  'Logical Capability':{te:'తార్కిక సామర్థ్యం',hi:'तार्किक क्षमता'},
  'Mental Reasoning':{te:'మానసిక తార్కిక సామర్థ్యం',hi:'मानसिक तर्कशक्ति'},
  'Physics':{te:'భౌతికశాస్త్రం',hi:'भौतिकी'},
  'Chemistry':{te:'రసాయనశాస్త్రం',hi:'रसायन विज्ञान'},
  'Biology':{te:'జీవశాస్త్రం',hi:'जीवविज्ञान'},
  'Computer Knowledge':{te:'కంప్యూటర్ పరిజ్ఞానం',hi:'कंप्यूटर ज्ञान'},
  'Financial Awareness':{te:'ఆర్థిక అవగాహన',hi:'वित्तीय जागरूकता'},
  'English Language':{te:'ఆంగ్ల భాష',hi:'अंग्रेज़ी भाषा'},
  'Hindi Language':{te:'హిందీ భాష',hi:'हिंदी भाषा'},
};
const syllabusLabelsByName=new Map(Object.entries(syllabusLabels).map(([name,labels])=>[name.toLowerCase(),labels]));

function examSyllabus(exam,questions,scoring){
  const title=clean(exam.title).replace(/[–—-]/g,' ').replace(/\s+/g,' ');
  let fallback=clean(exam.subject)||'Exam content';
  if(/^(?:AP )?DSC.*\b(?:SA|School Assistants?)\s+Mathematics\b/i.test(title))fallback='Mathematics';
  if(/^(?:AP )?DSC.*\b(?:SA|School Assistants?)\s+English\b/i.test(title))fallback='English';
  if(/\bGeneral Aptitude\b/i.test(title))fallback='General Aptitude';

  const headingOf=q=>{
    const heading=clean(q.sectionHeading||q.sectionHeadingTranslations?.en);
    return /^exam specifications\b/i.test(heading)?'':heading;
  };
  const hasSections=questions.some(q=>clean(q.section)||headingOf(q));
  const legacySgt=!hasSections&&questions.length===100&&/^SAMPLE AP DSC SGT 2026 Common Sections Practice Test 01$/i.test(title);
  const legacyTelugu=!hasSections&&questions.length===160&&/^AP DSC 2026 SA Telugu Grand Mock Test 0[1-7]$/i.test(title);
  const legacyCbt2=exam.type==='rrb ntpc cbt-2'&&questions.length===120&&
    /^exam specifications\b/i.test(clean(questions[0]?.sectionHeading))&&
    headingOf(questions[35])==='General Intelligence and Reasoning'&&headingOf(questions[70])==='General Awareness';

  // These older imports omit section metadata. Their boundaries follow the stored papers.
  const common=['GK & Current Affairs','Perspectives in Education','Educational Psychology'];
  const sgtJuneShiftOne=!hasSections&&questions.length===160&&title==='AP DSC SGT 2025 19 June Shift 1';
  const boundaries=sgtJuneShiftOne?[[0,common[0]],[16,common[1]],[24,common[2]],[40,'Telugu'],
    [64,'English'],[88,'Mathematics'],[112,'Science'],[136,'Social Studies']]
    :legacySgt?[[0,common[0]],[40,common[1]],[60,common[2]]]
    :legacyTelugu?[[0,common[0]],[20,common[1]],[30,common[2]],[40,'Telugu Content'],[120,'Telugu Methodology']]
    :legacyCbt2?[[0,'Mathematics'],[35,'General Intelligence and Reasoning'],[70,'General Awareness']]:[];
  const starts=new Map(boundaries);
  const rows=new Map();
  let section=fallback;
  for(const [index,q] of questions.entries()){
    const heading=headingOf(q);
    section=starts.get(index)||clean(q.section)||heading||section;
    if(/^(?:general knowledge (?:and|&) current affairs|gk & current affairs)$/i.test(section))section=common[0];
    if(!rows.has(section))rows.set(section,{title:section,translations:{...syllabusLabelsByName.get(section.toLowerCase())},questions:0,marks:0});
    const row=rows.get(section);
    if(heading&&heading.toLowerCase()===section.toLowerCase()&&q.sectionHeadingTranslations){
      for(const lang of ['te','hi']){
        const label=clean(q.sectionHeadingTranslations[lang]);
        if(label&&label.toLowerCase()!==section.toLowerCase())row.translations[lang]=label;
      }
    }
    row.questions++;
    const marks=Number(q.marks)>0?Number(q.marks):1;
    row.marks+=marks;
    if(scoring){
      const answer=scoring.answers[q.id];
      const outcome=questionOutcome(q,answer);
      const awarded=scoring.gate ? gateScoreThirds(q,outcome.status) / 3 : outcome.status==='correct' ? marks : outcome.status==='wrong' ? -scoring.wrongAnswerPenalty : 0;
      row.score=(row.score ?? 0)+awarded;
    }
  }
  return {sections:[...rows.values()],totalMarks:[...rows.values()].reduce((sum,row)=>sum+row.marks,0)};
}
app.get('/api/exams/:id/details',auth,asyncRoute(async(req,res)=>{
  const exam=await c('exams').findOne({id:req.params.id,is_archived:{$ne:true}});
  if(!exam)return err(res,404,'Exam not found');
  const paper=await readExamPaper(exam,null,{
    marks:1,section:1,sectionHeading:1,sectionHeadingTranslations:1,topicHeading:1,topicHeadingTranslations:1,
  });
  const notices=new Set();
  for(const question of paper.questions){
    for(const heading of [question.topicHeading||question.topicHeadingTranslations?.en,question.sectionHeading||question.sectionHeadingTranslations?.en]){
      if(/^(?:exam specifications|(?:official |recruitment |exam )?notification)\b/i.test(clean(heading)))notices.add(clean(heading));
    }
  }
  const mockFee=isGateDa(paper.exam)?gateExamFee(paper.exam,gateFeeInr):isDscSgtExam(paper.exam)?(accessType(paper.exam)==='free'?0:fee()):isSoftwareInterviewType(paper.exam.type)?softwareInterviewFeeInr:null;
  const isFree=mockFee!==null&&(isFreeRegisteredExam(paper.exam,req.user)||hasGateDaQaAccess(paper.exam,req.user));
  res.json({
    title:paper.exam.title,
    ...(mockFee!==null&&{mockAccess:{free:isFree,feeInr:isFree?0:mockFee}}),
    ...(isGateDa(paper.exam)&&{gateDa:true,gateDaPricing:gateDaPricing(paper.exam)}),
    duration:paper.exam.duration,
    questionCount:paper.questions.length,
    syllabus:examSyllabus(paper.exam,paper.questions),
    ...(paper.exam.interview_practice&&{interviewPractice:paper.exam.interview_practice}),
    notices:[...notices],
  });
}));
app.patch('/api/admin/exams/lock-by-type',auth,admin,asyncRoute(async(req,res)=>{
 const {type,locked}=req.body??{};
 if(typeof type!=='string'||!type.trim()||typeof locked!=='boolean')
   return err(res,400,'An exam type and lock status are required');
 const session=mongo.startSession();
 try {
   const result=await session.withTransaction(async()=>{
     const filter={type,is_archived:{$ne:true},is_locked:locked?{$ne:true}:true};
     const exams=await c('exams').find(filter,{session,projection:{id:1,_id:0}}).toArray();
     if(!exams.length)return {changed:0,closed:0};
     const ids=exams.map(exam=>exam.id);
     const updated=await c('exams').updateMany({...filter,id:{$in:ids}},{$set:{is_locked:locked}},{session});
     if(!locked)return {changed:updated.modifiedCount,closed:0};
     const now=new Date();
     const attempts=await c('sessions').updateMany(
       {exam_id:{$in:ids},status:'active',expires_at:{$gt:now}},
       {$set:{status:'closed_by_admin',closed_at:now}},{session});
     return {changed:updated.modifiedCount,closed:attempts.modifiedCount};
   });
   res.json({success:true,...result});
 } finally {
   await session.endSession();
 }
}));
app.patch('/api/admin/exams/:id/lock',auth,admin,asyncRoute(async(req,res)=>{
 const locked=req.body?.locked;
 if(typeof locked!=='boolean')return err(res,400,'locked must be boolean');
 const examId=req.params.id;
 const session=mongo.startSession();
 try {
   const closed=await session.withTransaction(async()=>{
     const exam=await c('exams').findOneAndUpdate({id:examId},{$set:{is_locked:locked}},
       {session,returnDocument:'after'});
     if(!exam)throw Object.assign(new Error('Exam not found'),{status:404});
     if(!locked)return 0;
     const now=new Date();
     const result=await c('sessions').updateMany({exam_id:examId,status:'active',expires_at:{$gt:now}},
       {$set:{status:'closed_by_admin',closed_at:now}},{session});
     return result.modifiedCount;
   });
   res.json({success:true,locked,closed});
 } finally {
   await session.endSession();
 }
}));
app.get('/api/exam/session/:id/status',auth,asyncRoute(async(req,res)=>{
 const attempt=await c('sessions').findOne({id:req.params.id,user_id:uid(req.user)},{projection:{status:1}});
 if(!attempt)return err(res,404,'Session not found');
 res.json({status:attempt.status});
}));
app.get('/api/exam/get-active',optionalAuth,asyncRoute(async(req,res)=>{
 const {type='',mock='',access='sample'}=req.query;
 const examId=clean(req.query.exam_id);
 let exam=examId?await c('exams').findOne({id:examId}):await c('exams').findOne({type:clean(type).toLowerCase(),...(mock?{mock:clean(mock)}:{})},{sort:{created_at:-1}});
 if(!exam&&req.user?.role==='admin'&&!examId)exam=await c('exams').findOne({},{sort:{created_at:-1}});
 if(!exam)return err(res,404,'Exam not found');if(exam.is_archived===true && req.user?.role!=='admin')return err(res,404,'Exam not found');
 // Every published exam follows its database setting, regardless of URL access=free/sample/paid.
 if(!req.user)return err(res,401,'Registered student login required');
 if(exam.is_locked===true)return err(res,423,'This exam is locked for maintenance.');
 const attempt=await c('sessions').findOne({
   user_id:uid(req.user),exam_id:exam.id,status:'active',expires_at:{$gt:new Date()},
 });
 if(!attempt&&req.user.role!=='admin'&&!isFreeRegisteredExam(exam,req.user)&&!hasGateDaQaAccess(exam,req.user)&&!await hasExamPayment(exam,req.user))
   return err(res,403,'Payment approval required',{paymentRequired:true,exam:studentExamPublic(exam,req.user)});
 const paper=await readExamPaper(exam,attempt);
 exam=paper.exam;
 const questions=paper.questions;
 if(!questions.length)return err(res,404,'This exam has no questions');
 const interview=exam.interview_practice;
 res.json({
  success: true,
  ...studentExamPublic(exam,req.user),
  actualType: exam.type,
  questionRevision: exam.question_revision ?? 0,
  syllabus: examSyllabus(exam,questions),
  ...(interview&&{interviewPractice:interview.tasks
    ? {track:interview.track,tasks:interview.tasks}
    : {track:interview.track,task:interview.task,oral:interview.oral,
      workedExamples:interviewWorkedExamples(interview.task[0])}}),
  questions: questions.map(({
    id, question, options, questionTranslations, optionTranslations, questionImages, optionImages, topicHeading, sectionHeading, topicHeadingTranslations, sectionHeadingTranslations, marks, question_type
  }) => ({
    id,
    question,
    options,
    ...(topicHeading && {topicHeading}),
    ...(sectionHeading && {sectionHeading}),
    ...(topicHeadingTranslations && {topicHeadingTranslations}),
    ...(sectionHeadingTranslations && {sectionHeadingTranslations}),
    questionImages: questionImages || [],
    optionImages: optionImages || [[], [], [], []],
    marks: marks || 1,
    questionTranslations: questionTranslations || {},
    optionTranslations: optionTranslations || {},
    ...(question_type && {question_type}),
    optionLabels: ['NUMERICAL','NAT'].includes(question_type) ? [] : ['A', 'B', 'C', 'D'],
    ...(exam.id === LEGACY_FREE_EXAM_ID
      ? (ARE_TRANSLATIONS[question] || {})
      : {})
  }))
});
}));
const writeResult=createResultWriter({mongo,collection:c});
const writeCompletion=createCompletionWriter({mongo,collection:c});
const startExam=createExamStarter({mongo,collection:c,makeId:id,previousRrbPaper,usesPreviousRrbPaper});
app.post('/api/exam/session',auth,asyncRoute(async(req,res)=>{
  const examId=clean(req.body.examId);
  const exam=await c('exams').findOne({id:examId});
  if(!exam || (exam.is_archived===true && req.user.role!=='admin')) return err(res,404,'Exam not found');
  const canStart=req.user.role==='admin'||isFreeRegisteredExam(exam,req.user)||await hasExamPayment(exam,req.user);

  const revision=req.body.questionRevision ?? 0;

  const outcome=await startExam(examId,{userId:uid(req.user),isAdmin:req.user.role==='admin',revision,canStart,validateAccess:current=>{if(req.user.role!=='admin'&&(accessType(current)!==accessType(exam)||examPaymentType(current)!==examPaymentType(exam)||examPaymentMock(current)!==examPaymentMock(exam)))return {status:409,message:'Exam access changed. Refresh and try again.'};if(!canStart&&!hasGateDaQaAccess(current,req.user))return {status:403,message:'Payment approval required'};return null;}}); if(outcome.status)return err(res,outcome.status,outcome.message); const attempt=outcome.attempt;
  res.json({success:true,attemptId:attempt.id,expiresAt:iso(attempt.expires_at),answers:attempt.answers,answerRevision:attempt.answer_revision||0,
    ...(isGateDa(exam)&&isSupportedGatePaper(exam.type)&&{questionTimeMs:attempt.question_time_ms||{}})});
}));
app.put('/api/exam/session/:id/answers',auth,asyncRoute(async(req,res)=>{
 const s=await c('sessions').findOne({id:req.params.id,user_id:uid(req.user),status:'active'});
 if(!s||s.expires_at<=new Date())return err(res,409,'Session expired or unavailable');
 const revision=Number(req.body?.revision);
 if(!Number.isSafeInteger(revision)||revision<1)return err(res,400,'Valid answer revision required');
 const exam=await c('exams').findOne({id:s.exam_id});
 if(!exam)return err(res,404,'Exam not found');
 const paper=await readExamPaper(exam,s,{id:1,question_type:1});
 const validIds=new Map(paper.questions.map(q=>[q.id,q]));
 const answers={};for(const [k,v] of Object.entries(req.body.answers||{})){const q=validIds.get(k);if(q){const answer=normalizeExamAnswer(q,v);if(answer!==null)answers[k]=answer;}}
 const fields={answers,answer_revision:revision};
 const times=req.body?.questionTimeMs;
 if(isGateDa(paper.exam)&&isSupportedGatePaper(paper.exam.type)&&times&&typeof times==='object'&&!Array.isArray(times)){
   const saved={...s.question_time_ms};
   const maxMs=Math.min(Date.now()-s.created_at.getTime(),s.expires_at.getTime()-s.created_at.getTime());
   for(const [key,ms] of Object.entries(times)){
     if(validIds.has(key)&&Number.isSafeInteger(ms)&&ms>0&&ms<=maxMs+1000) saved[key]=Math.max(saved[key]||0,ms);
   }
   if(Object.values(saved).reduce((total,ms)=>total+ms,0)<=maxMs+1000) fields.question_time_ms=saved;
 }
 // An older in-flight request must never replace a newer answer snapshot.
 const updated=await c('sessions').updateOne({id:s.id,user_id:uid(req.user),status:'active',expires_at:{$gt:new Date()},$or:[{answer_revision:{$lt:revision}},{answer_revision:{$exists:false}}]},{$set:fields});
 if(!updated.modifiedCount){const latest=await c('sessions').findOne({id:s.id,user_id:uid(req.user)});if(!latest||latest.status!=='active'||latest.expires_at<=new Date())return err(res,409,'Session expired or unavailable');return res.json({success:true,stale:true,answerRevision:latest.answer_revision||0});}
 res.json({success:true,answerRevision:revision});
}));
app.post('/api/exam/session/:id/finish',auth,asyncRoute(async(req,res)=>{const session=await c('sessions').findOne({id:req.params.id,user_id:uid(req.user)});if(!session)return err(res,404,'Session not found');const result=await c('results').findOne({attempt_id:session.id,user_id:uid(req.user)},{projection:{_id:1}});if(!result)return err(res,409,'Submit exam results before finishing session');await c('sessions').updateOne({id:session.id,user_id:uid(req.user),status:'active'},{$set:{status:'finished',finished_at:new Date()}});res.json({success:true});}));
app.post('/api/exam/sample-leads',rate,asyncRoute(async(req,res)=>{const b=req.body||{};if(!clean(b.name)||!validEmail(clean(b.email))||!clean(b.phone))return err(res,400,'Name, email and phone required');await c('sample_leads').insertOne({id:id(),name:clean(b.name),email:clean(b.email),phone:clean(b.phone),exam_type:clean(b.exam_type||b.type),mock:clean(b.mock),sample_year:clean(b.sampleYear),access_mode:clean(b.access_mode),exam_url:clean(b.exam_url),created_at:new Date()});res.json({success:true});}));
app.post('/api/results/submit', optionalAuth, asyncRoute(async (req, res) => {
  const b = req.body || {};
  const exam = await c('exams').findOne({ id: clean(b.exam_id) });

  if (!exam) return err(res, 404, 'Exam not found');

  const sample = false;
  // All admin-managed exams require an authenticated server session.

  if (!req.user) return err(res, 401, 'Login required');

  const s = b.attempt_id
    ? await c('sessions').findOne({
        id: clean(b.attempt_id),
        exam_id: exam.id,
        user_id: uid(req.user)
      })
    : null;

  if (!s) return err(res, 409, 'Active exam session required');
  const previous = await c('results').findOne({ attempt_id: s.id, user_id: uid(req.user) }, {projection:{review:0}});
  if (previous) {
    const participants = await c('results').countDocuments(examRankGroup(previous));
    const rank = 1 + await c('results').countDocuments({ ...examRankGroup(previous), score: { $gt: previous.score } });
    return res.json({success:true,alreadySubmitted:true,reviewId:previous.reviewAvailable?previous.id:null,score:previous.score,total:previous.total,percentage:previous.percentage,sectionScores:previous.sectionScores,rank,participants,risk:previous.risk,whatsappAdminUrl:resultWhatsAppUrl(previous,rank,participants),message:'Result already saved'});
  }

  if (
    s.status !== 'active' ||
    s.expires_at.getTime() + 60000 < Date.now()
  ) {
    return err(res, 409, 'Active exam session required');
  }

  const paper = await readExamPaper(exam,s);
  const qs = paper.questions;

  if (!qs.length) return err(res, 409, 'Exam has no questions');

  const answers = s.answers;
  const hasOneThirdPenalty = paper.exam.wrong_answer_penalty === 'one-third' ||
    paper.exam.type === 'rrb station master cbt';
  const wrongAnswerPenalty = paper.exam.type === 'jee main' ? 1 : hasOneThirdPenalty ? 1 / 3 : 0;
  const gate = isSupportedGatePaper(paper.exam.type);
  let gateTotalThirds = 0;
  let correctMarks = 0;
  let wrong = 0;
  let answered = 0;

  for (const q of qs) {
    const outcome = questionOutcome(q, answers[q.id]);
    if (gate) gateTotalThirds += gateScoreThirds(q, outcome.status);
    if (outcome.selected !== null) answered++;
    if (outcome.status === 'correct') {
      correctMarks += Number(q.marks) > 0 ? Number(q.marks) : 1;
    } else if (outcome.status === 'wrong') {
      wrong++;
    }
  }

const score = gate ? Number((gateTotalThirds / 3).toFixed(2)) : wrongAnswerPenalty ? Number((correctMarks - wrong * wrongAnswerPenalty).toFixed(2)) : correctMarks;
const maximumMarks = qs.reduce(
  (sum, q) => sum + (Number(q.marks) > 0 ? Number(q.marks) : 1),
  0
);

  const review = buildExamReview(qs.map(q => exam.id === LEGACY_FREE_EXAM_ID
    ? {...q,...(ARE_TRANSLATIONS[q.question]||{})}
    : q), answers, wrongAnswerPenalty, gate, isGateDa(paper.exam), s.question_time_ms);
  addTeluguAnswerFeedback(review, qs);
  const sectionScores = examSyllabus(paper.exam, qs, {answers,wrongAnswerPenalty,gate}).sections.map(row => ({
    title: row.title,
    translations: row.translations,
    score: Number(row.score.toFixed(2)),
    total: row.marks,
  }));
  const result = {
    id: id(),
    attempt_id: s.id,
    user_id: uid(req.user),
    studentId: req.user.username,
    name: req.user.name,
    email: req.user.email,
    phone: req.user.phone,
    exam_id: exam.id,
    exam: paper.exam.title,
    exam_key: clean(b.exam_key) || exam.id,
    reviewAvailable: Boolean(review),
    ...(review ? { review } : {}),
    ...(sectionScores.length ? { sectionScores } : {}),
    score,
    total: maximumMarks,
	percentage: Number((score / maximumMarks * 100).toFixed(2)),
    risk: Math.min(100, Math.max(0, Number(b.risk) || 0)),
    riskTypes: b.riskTypes || {},
    created_at: new Date()
  };

  // Persist the result BEFORE finalizing the session. A failed insert must not
  // strand an attempt in the finished state with no result.
  // The unique results.attempt_id index arbitrates concurrent submissions.
  try {
    const outcome=await writeResult(exam.id,result); if(outcome.status)return err(res,outcome.status,outcome.message); if(outcome.alreadySubmitted)throw Object.assign(new Error('Result already exists'),{code:11000});
  } catch (e) {
    if (e.code !== 11000) throw e;
    const existing = await c('results').findOne({attempt_id:s.id,user_id:uid(req.user)},{projection:{review:0}});
    if (!existing) throw e;
    const participants = await c('results').countDocuments(examRankGroup(existing));
    const rank = 1 + await c('results').countDocuments({...examRankGroup(existing),score:{$gt:existing.score}});
    await c('sessions').updateOne({id:s.id,user_id:uid(req.user),status:'active'},{$set:{status:'finished',finished_at:new Date()}});
    return res.json({success:true,alreadySubmitted:true,reviewId:existing.reviewAvailable?existing.id:null,score:existing.score,total:existing.total,percentage:existing.percentage,sectionScores:existing.sectionScores,rank,participants,risk:existing.risk,whatsappAdminUrl:resultWhatsAppUrl(existing,rank,participants),message:'Result already saved'});
  }

  const group = examRankGroup(result);
  const participants = await c('results').countDocuments(group);

  const rank = 1 + await c('results').countDocuments({
    ...group,
    score: { $gt: score }
  });

  try {
    await writeCompletion(exam.id,result.id,rank,{id:id(),name:result.name,email:result.email,phone:result.phone,exam_title:exam.title,details:{...result,rank,participants,answered},created_at:new Date()});
  } catch (auxError) {
    console.error('Result persisted; ancillary ranking/completion write failed',auxError);
  }

  const whatsappText = [
    'KCDHANUNJAY INFOSYS - Exam Result',
    `Student: ${result.name}`,
    `Student ID: ${result.studentId}`,
    `Exam: ${result.exam}`,
    `Score: ${result.score}/${result.total}`,
    `Percentage: ${result.percentage}%`,
    `Rank: ${rank} of ${participants}`
  ].join('\n');
  const whatsappAdminUrl = `https://wa.me/919494705353?text=${encodeURIComponent(whatsappText)}`;

  void sendResultEmails(result, rank, participants).catch(error => {
    console.error('Result notification dispatch failed:', error.message);
  });

  res.json({
    success: true,
    reviewId: result.reviewAvailable ? result.id : null,
    score,
    total: maximumMarks,
    percentage: result.percentage,
    sectionScores: result.sectionScores,
    rank,
    participants,
    risk: result.risk,
    whatsappAdminUrl,
    message: 'Result saved'
  });
}));

app.get('/api/results/admin/history',auth,admin,asyncRoute(async(req,res)=>{const rows=await c('results').find({},{projection:{review:0}}).sort({created_at:-1}).limit(100).toArray();const examIds=[...new Set(rows.map(r=>r.exam_id).filter(Boolean))];const scores=examIds.length?await c('results').find({exam_id:{$in:examIds}},{projection:{exam_id:1,score:1,total:1}}).toArray():[];const byExam=new Map();for(const r of scores){if(!byExam.has(examRankKey(r)))byExam.set(examRankKey(r),[]);byExam.get(examRankKey(r)).push(Number(r.score)||0);}res.json({results:rows.map(r=>({id:r.id,reviewAvailable:r.reviewAvailable===true,studentId:r.studentId,exam:r.exam,score:r.score,percentage:r.percentage,rank:1+(byExam.get(examRankKey(r))||[]).filter(score=>score>Number(r.score||0)).length,completedAt:r.created_at}))});}));
// Student-owned result history. Never trust a student ID supplied by the browser.
app.get('/api/results/my-history',auth,asyncRoute(async(req,res)=>{
  if(req.user.role!=='student')return err(res,403,'Student access required');
  const rows=await c('results').find({user_id:uid(req.user)},{projection:{review:0}}).sort({created_at:-1}).limit(100).toArray();
  const examIds=[...new Set(rows.map(r=>r.exam_id).filter(Boolean))];
  const all=examIds.length?await c('results').find({exam_id:{$in:examIds}},{projection:{exam_id:1,score:1,total:1}}).toArray():[];
  const scores=new Map();
  for(const r of all){if(!scores.has(examRankKey(r)))scores.set(examRankKey(r),[]);scores.get(examRankKey(r)).push(Number(r.score)||0);}
  res.json({success:true,results:rows.map(r=>({
    id:r.id,exam:r.exam,score:r.score,total:r.total,percentage:r.percentage,
    rank:1+(scores.get(examRankKey(r))||[]).filter(score=>score>Number(r.score||0)).length,
    completedAt:r.created_at,reviewAvailable:r.reviewAvailable===true
  }))});
}));
app.get('/api/results/:id/review',auth,asyncRoute(async(req,res)=>{
  res.set('Cache-Control','no-store');

  const role = req.user.role;

  if(role !== 'student' && role !== 'admin'){
    return err(res,403,'Student or admin access required');
  }

  const result = role === 'admin'
    ? await c('results').findOne(
        {id:req.params.id},
        {
          projection:{
            _id:0,
            exam:1,
            exam_id:1,
            score:1,
            total:1,
            percentage:1,
            created_at:1,
            review:1
          }
        }
      )
    : await getOwnedExamReview(
        c('results'),
        req.params.id,
        uid(req.user)
      );

  if(!result){
    return err(res,404,'Result not found');
  }

  if(!result.review){
    return err(res,404,'Question review is unavailable for this attempt.');
  }

  addTrilingualAnswerFeedback(result.review);
  const reviewExam=result.exam_id ? await c('exams').findOne({id:result.exam_id},{projection:{type:1,subject:1,title:1}}) : null;
  if(isGateDa(reviewExam||result)){
    const scope={exam_id:result.exam_id};
    result.gateDaAnalysis=daAnalysis(result.review.rows);
    if(result.exam_id){
      result.gateDaAnalysis.platformRank=1+await c('results').countDocuments({...scope,score:{$gt:result.score}});
      result.gateDaAnalysis.attempts=await c('results').countDocuments(scope);
    }
  }
  delete result.exam_id;

  res.json({
    success:true,
    viewerRole:role,
    result
  });
}));
const fee=()=>{const n=Number(process.env.EXAM_FEE_INR||10);return Number.isFinite(n)&&n>=0?n:10;};
const rrbPaymentTypes=new Set(['rrb ntpc cbt-1','rrb ntpc cbt-2']);
const legacyCbt2PaymentType='general awareness 50, maths 35, reasoning 35';
function studentPaymentFee(exam){
  if(isGateExam(exam))return gateExamFee(exam,gateFeeInr)||gateFeeInr;
  if(isSoftwareInterviewType(exam.type))return softwareInterviewFeeInr;
  return rrbPaymentTypes.has(exam.type)&&Number.isFinite(exam.fee_inr)&&exam.fee_inr>0?exam.fee_inr:fee();
}
async function paymentTerms(key,user){
  if(key.mock.startsWith(studentPaymentPrefix)){
    const exam=await c('exams').findOne({
      id:key.mock.slice(studentPaymentPrefix.length),is_archived:{$ne:true}
    });
    if(!exam||examPaymentType(exam)!==key.exam_type||studentAccessMode(exam,user)!=='paid'||
      accessType(exam)!=='free')
      throw Object.assign(new Error('Student-specific checkout unavailable'),{status:403});
    return {amount:studentPaymentFee(exam),title:exam.title};
  }
  if(bundlePayment(key)){
    const exams=await c('exams').find({id:{$in:gateDaBundle.ids}}).toArray();
    const byId=new Map(exams.filter(bundleMember).map(e=>[e.id,e]));
    if(!gateDaBundle.ids.every(id=>byId.has(id)))
      throw Object.assign(new Error('The 10-mock bundle is currently unavailable.'),{status:409});
    return {amount:gateDaBundle.amount,title:gateDaBundle.title,bundleExams:gateDaBundle.ids.map(id=>({id,title:byId.get(id).title}))};
  }
  if(key.mock.startsWith(individualPaymentPrefix)){
    const exam=await c('exams').findOne({
      id:key.mock.slice(individualPaymentPrefix.length),individual_payment:true,is_archived:{$ne:true}
    });
    if(!exam||isGateExam(exam)||examPaymentType(exam)!==key.exam_type||accessType(exam)!=='paid')
      throw Object.assign(new Error('Paid exam unavailable'),{status:404});
    const amount=isSoftwareInterviewType(exam.type)?softwareInterviewFeeInr
      :rrbPaymentTypes.has(exam.type)&&Number.isFinite(exam.fee_inr)&&exam.fee_inr>0?exam.fee_inr:fee();
    if(!Number.isFinite(amount)||amount<=0)
      throw Object.assign(new Error('Exam fee unavailable'),{status:404});
    return {amount,title:exam.title};
  }
  if(key.mock.startsWith(gatePaymentPrefix)){
    const exam=await c('exams').findOne({
      id:key.mock.slice(gatePaymentPrefix.length),type:key.exam_type,is_archived:{$ne:true}
    });
    if(!exam||!isGateExam(exam)||accessType(exam)!=='paid')
      throw Object.assign(new Error('Paid GATE exam unavailable'),{status:404});
    return {amount:gateExamFee(exam,gateFeeInr),title:exam.title};
  }

  const freeSgt=()=>Object.assign(new Error('AP DSC SGT exams are free. Open the Exams List to start.'),{status:409});
  if(key.exam_type===dscSgtPaymentType)throw freeSgt();
  const matchingExams=await c('exams').find({type:key.exam_type,mock:key.mock,is_archived:{$ne:true}},
    {projection:{title:1,type:1,subject:1}}).toArray();
  if(matchingExams.length&&matchingExams.every(isDscSgtExam))throw freeSgt();
  if(/\bgate\b/i.test(key.exam_type)||matchingExams.some(isGateExam))
    throw Object.assign(new Error('Open your specific GATE exam to get its payment details.'),{status:409});
  if(isSoftwareInterviewType(key.exam_type)){
    const exam=await c('exams').findOne({type:key.exam_type,mock:key.mock,is_archived:{$ne:true}});
    if(!exam||accessType(exam)!=='paid')throw Object.assign(new Error('Paid exam unavailable'),{status:404});
    return {amount:softwareInterviewFeeInr,title:exam.title};
  }
  if(!rrbPaymentTypes.has(key.exam_type)){
    if(key.exam_type===legacyCbt2PaymentType&&!await c('exams').findOne({
      type:key.exam_type,mock:key.mock,access_type:'paid',is_archived:{$ne:true},
    },{projection:{_id:1}})){
      throw Object.assign(new Error('Reopen the exam to get the updated payment details'),{status:404});
    }
    return {amount:fee(),title:key.exam_type};
  }
  const exam=await c('exams').findOne({type:key.exam_type,mock:key.mock,access_type:'paid',is_archived:{$ne:true}});
  if(!exam||!Number.isFinite(exam.fee_inr)||exam.fee_inr<=0){
    throw Object.assign(new Error('Paid exam unavailable'),{status:404});
  }
  return {amount:exam.fee_inr,title:exam.title};
}
app.get('/api/payment/config',asyncRoute(async(req,res)=>{
  const key=paidKey(req.query.type,req.query.mock);
  const user=key.mock.startsWith(studentPaymentPrefix)?await getUser(bearer(req)):null;
  const {amount,title,bundleExams}=await paymentTerms(key,user);
  res.json({amount,title,...(bundleExams&&{bundleExams}),paymentPhone:process.env.PAYMENT_PHONE||'',upiId:process.env.PAYMENT_UPI_ID||''});
}));
const paymentScreenshot = multer({
  storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req,file,cb) => cb(null,['image/png','image/jpeg','image/webp'].includes(file.mimetype)),
});
app.post('/api/payment/notify',auth,paymentScreenshot.single('screenshot'),asyncRoute(async(req,res)=>{const reference=clean(req.body.reference).toUpperCase();if(!/^[A-Z0-9-]{8,40}$/.test(reference)||!req.file||!['image/png','image/jpeg','image/webp'].includes(req.file.mimetype))return err(res,400,'Valid UTR and image screenshot required');const key=paidKey(req.body.exam_type,req.body.mock);if(!key.exam_type)return err(res,400,'Exam type required');const {amount,title,bundleExams}=await paymentTerms(key,req.user);const p={id:id(),...(bundleExams&&{bundle_purchase_key:uid(req.user),bundle_exam_ids:bundleExams.map(e=>e.id)}),user_id:uid(req.user),name:req.user.name,email:req.user.email,exam_type:key.exam_type,mock:key.mock,exam_title:title,amount,reference_id:reference,status:'created',screenshot:{data:req.file.buffer,contentType:req.file.mimetype},created_at:new Date()};try{await c('payments').insertOne(p);}catch(e){if(e.code===11000)return err(res,409,e.keyPattern?.bundle_purchase_key?'A bundle payment is already pending or approved.':'This UTR has already been submitted');throw e;}res.status(201).json({success:true,message:'Submitted for manual verification. Exam remains locked until approval.'});}));
app.get('/api/payment/status',auth,asyncRoute(async(req,res)=>{const p=await c('payments').findOne({user_id:uid(req.user),...paidKey(req.query.type,req.query.mock)},{sort:{created_at:-1},projection:{screenshot:0}});const isPaid=await paid(req.user,req.query.type,req.query.mock);res.json({isPaid,payment:p?{...p,id:p.id}:null});}));
app.get('/api/payments/history',auth,asyncRoute(async(req,res)=>res.json({payments:await c('payments').find({user_id:uid(req.user)},{projection:{screenshot:0}}).sort({created_at:-1}).limit(100).toArray()})));
secure('/api/admin/payment-requests',async(req,res)=>{const rows=await c('payments').find({},{projection:{screenshot:0}}).sort({created_at:-1}).limit(200).toArray();res.json({payments:rows.map(p=>({...p,screenshot_url:`/api/admin/payment-requests/${encodeURIComponent(p.id)}/screenshot`}))});});
app.get('/api/admin/payment-requests/:id/screenshot',auth,admin,asyncRoute(async(req,res)=>{const p=await c('payments').findOne({id:req.params.id});if(!p?.screenshot)return err(res,404,'Screenshot not found');res.type(p.screenshot.contentType).send(p.screenshot.data.buffer?Buffer.from(p.screenshot.data.buffer):p.screenshot.data);}));
app.patch('/api/admin/payment-requests/:id',auth,admin,asyncRoute(async(req,res)=>{if(!['paid','failed'].includes(req.body.status))return err(res,400,'Status must be paid or failed');const p=await c('payments').findOne({id:req.params.id});if(!p)return err(res,404,'Payment not found');if(p.status!=='created')return err(res,409,'Payment already reviewed');const now=new Date();const review=await c('payments').updateOne({id:p.id,status:'created'},{$set:{status:req.body.status,reviewed_at:now,reviewed_by:uid(req.user)},...(p.bundle_purchase_key&&req.body.status==='failed'&&{$unset:{bundle_purchase_key:''}})});if(!review.matchedCount)return err(res,409,'Payment already reviewed');await c('audit').insertOne({id:id(),created_at:now,actor:req.user.email,previous_status:p.status,new_status:req.body.status,amount:p.amount,reference_id:p.reference_id,note:'Manual review; verify transaction outside application'});res.json({success:true,message:'Payment reviewed'});}));
secure('/api/admin/revenue-summary',async(req,res)=>{const rows=await c('payments').find({},{projection:{screenshot:0}}).sort({created_at:-1}).limit(10000).toArray();res.json({approvedCount:rows.filter(p=>p.status==='paid').length,grossRevenue:rows.filter(p=>p.status==='paid').reduce((n,p)=>n+p.amount,0),pendingCount:rows.filter(p=>p.status==='created').length,rejectedCount:rows.filter(p=>p.status==='failed').length,recent:rows.slice(0,20)});});
secure('/api/admin/payment-audit',async(req,res)=>res.json({logs:await c('audit').find().sort({created_at:-1}).limit(100).toArray()}));
secure('/api/admin/database-summary',async(req,res)=>{const names=['users','exams','questions','sessions','results','payments','sample_leads','login_logs','alerts','completions'];res.json({databaseName:db.databaseName,collections:await Promise.all(names.map(async name=>({key:name,label:name,count:await c(name).countDocuments(),note:'MongoDB Atlas collection'})))});});
secure('/api/admin/students',async(req,res)=>{
  const {from,to}=req.query;
  const filter={role:'student'};
  const dates={};
  for(const [value,bound] of [[from,'$gte'],[to,'$lt']]){
    if(value===undefined)continue;
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))
      return err(res,400,'Use valid registration dates in YYYY-MM-DD format');
    const utcDate=new Date(value+'T00:00:00Z');
    if(!Number.isFinite(utcDate.getTime())||utcDate.toISOString().slice(0,10)!==value)
      return err(res,400,'Use valid registration dates');
    // Convert midnight in India to UTC. The end bound is the next midnight.
    const midnight=new Date(value+'T00:00:00+05:30');
    if(bound==='$lt')midnight.setUTCDate(midnight.getUTCDate()+1);
    dates[bound]=midnight;
  }
  if(from&&to&&from>to)return err(res,400,'From date must be on or before To date');
  if(from||to)filter.created_at=dates;
  const us=await c('users').find(filter).sort({created_at:-1}).limit(500).toArray();
  const ids=us.map(uid);
  const payments=ids.length
    ? await c('payments').find(
        {user_id:{$in:ids},status:'paid'},
        {projection:{user_id:1,exam_type:1,mock:1,exam_title:1}}
      ).toArray()
    : [];
  const byUser=new Map();
  for(const p of payments){
    if(!byUser.has(p.user_id))byUser.set(p.user_id,[]);
    byUser.get(p.user_id).push({
      exam_type:p.exam_type,
      mock:p.mock,
      exam_title:p.exam_title
    });
  }
  res.json({
    total:await c('users').countDocuments({role:'student'}),
    filtered_total:from||to?await c('users').countDocuments(filter):undefined,
    students:us.map(u=>{
      const paid_exams=byUser.get(uid(u))||[];
      return {...cleanUser(u),is_paid:paid_exams.length>0,paid_exams};
    })
  });
});
app.post('/api/admin/students',auth,admin,asyncRoute(async(req,res)=>{const u=await createUser(req.body);res.status(201).json({success:true,student:cleanUser(u)});}));
app.post('/api/admin/students/bulk-delete',auth,admin,asyncRoute(async(req,res)=>{
  const ids=req.body?.student_ids;
  if(!Array.isArray(ids)||ids.length<1||ids.length>100)
    return err(res,400,'Select 1 to 100 students');
  if(!ids.every(id=>typeof id==='string'&&ObjectId.isValid(id)))
    return err(res,400,'Invalid student ID');

  const objectIds=ids.map(id=>new ObjectId(id));
  const studentIds=objectIds.map(id=>id.toHexString());
  if(new Set(studentIds).size!==ids.length)
    return err(res,400,'Duplicate student IDs');

  const result=await c('users').deleteMany({_id:{$in:objectIds},role:'student'});
  try {
    await c('audit').insertOne({
      action:'students_bulk_deleted',
      admin_id:uid(req.user),
      student_ids:studentIds,
      deleted_count:result.deletedCount,
      created_at:new Date()
    });
  } catch (auditError) {
    console.error('Bulk student delete audit logging failed:', auditError);
  }
  res.json({success:true,deleted:result.deletedCount});
}));
app.patch('/api/admin/students/bulk-status',auth,admin,asyncRoute(async(req,res)=>{
  const b=req.body||{};
  const ids=b.student_ids;
  const active=b.is_active;

  if(!Array.isArray(ids)||ids.length<1||ids.length>100)
    return err(res,400,'Select 1 to 100 students');

  if(typeof active!=='boolean')
    return err(res,400,'is_active must be boolean');

  if(!ids.every(x=>typeof x==='string'&&ObjectId.isValid(x)))
    return err(res,400,'Invalid student ID');

  const uniqueIds=[...new Set(ids.map(x=>new ObjectId(x).toHexString()))];

  if(uniqueIds.length!==ids.length)
    return err(res,400,'Duplicate student IDs');

  const objectIds=uniqueIds.map(x=>new ObjectId(x));

  const students=await c('users').find({
    _id:{$in:objectIds},
    role:'student'
  }).project({_id:1}).toArray();

  if(students.length!==uniqueIds.length)
    return err(res,404,'One or more students not found');

  const now=new Date();

  const result=await c('users').updateMany({
    _id:{$in:objectIds},
    role:'student'
  },{
    $set:{is_active:active,updated_at:now}
  });

  try {
  await c('audit').insertOne({
    action:active?'students_bulk_enabled':'students_bulk_disabled',
    admin_id:uid(req.user),
    student_ids:uniqueIds,
    matched_count:result.matchedCount,
    modified_count:result.modifiedCount,
    created_at:now
  });
  } catch (auditError) {
    console.error('Bulk student audit logging failed:', auditError);
  }

  res.json({
    success:true,
    matched:result.matchedCount,
    modified:result.modifiedCount,
    is_active:active
  });
}));
app.patch('/api/admin/student-exam-access',auth,admin,asyncRoute(async(req,res)=>{
  const {student_ids:students,exam_ids:exams,access_type:access}=req.body??{};
  if(!['free','paid','default'].includes(access)||!Array.isArray(students)||students.length<1||
    students.length>100||students.some(id=>typeof id!=='string'||!ObjectId.isValid(id))||
    !Array.isArray(exams)||exams.length<1||exams.length>100||
    exams.some(id=>typeof id!=='string'||!(/^[a-zA-Z0-9_-]{1,128}$/).test(id))||
    new Set(exams).size!==exams.length)
    return err(res,400,'Choose up to 100 students and 100 exams');
  const ids=[...new Set(students.map(id=>new ObjectId(id).toHexString()))].map(id=>new ObjectId(id));
  const updates=Object.fromEntries(exams.map(id=>['exam_access_modes.'+id,access==='default'?'':access]));
  const filter={role:'student',_id:{$in:ids}};
  const updated=await mongo.withSession(session=>session.withTransaction(async()=>{
    const fence=await c('exams').updateMany({id:{$in:exams},is_archived:{$ne:true}},{$inc:{attempt_start_revision:1}},{session});
    if(fence.matchedCount!==exams.length||
      await c('users').countDocuments(filter,{session})!==ids.length)
      throw Object.assign(new Error('A selected student or exam is unavailable. Refresh and retry.'),{status:409});
    return await c('users').updateMany(filter,access==='default'?{$unset:updates}:{$set:updates},{session});
  }));
  res.json({success:true,students:updated.matchedCount,exams:exams.length});
}));
app.patch('/api/admin/students/:id',auth,admin,asyncRoute(async(req,res)=>{if(!ObjectId.isValid(req.params.id))return err(res,400,'Invalid ID');const updates={};for(const field of ['name','email','phone'])if(req.body[field]!==undefined)updates[field]=clean(req.body[field]);if(updates.email)updates.email=updates.email.toLowerCase();if(updates.email&&!validEmail(updates.email)||updates.phone&&!validPhone(updates.phone))return err(res,400,'Invalid email or phone');if(typeof req.body.is_active==='boolean')updates.is_active=req.body.is_active;if(req.body.password){if(String(req.body.password).length<8)return err(res,400,'Password must be at least 8 characters');updates.passwordHash=await bcrypt.hash(req.body.password,12);}if(!Object.keys(updates).length)return err(res,400,'No changes');const result=await c('users').updateOne({_id:new ObjectId(req.params.id),role:'student'},{$set:updates,...(updates.passwordHash?{$inc:{tokenVersion:1}}:{})});if(!result.matchedCount)return err(res,404,'Student not found');res.json({success:true});}));
app.delete('/api/admin/students/:id',auth,admin,asyncRoute(async(req,res)=>{if(!ObjectId.isValid(req.params.id))return err(res,400,'Invalid ID');const result=await c('users').deleteOne({_id:new ObjectId(req.params.id),role:'student'});res.json({success:true,deleted:result.deletedCount});}));
for(const [route,collection,key] of [['sample-leads','sample_leads','leads'],['login-logs','login_logs','logs'],['cheating-alerts','alerts','alerts'],['exam-completions','completions','completions']]){secure(`/api/admin/${route}`,async(req,res)=>res.json({[key]:await c(collection).find().sort({created_at:-1}).limit(200).toArray()}));app.delete(`/api/admin/${route}`,auth,admin,asyncRoute(async(req,res)=>{await c(collection).deleteMany({});res.json({success:true});}));app.delete(`/api/admin/${route}/:id`,auth,admin,asyncRoute(async(req,res)=>{await c(collection).deleteOne({id:req.params.id});res.json({success:true});}));}
app.post('/api/admin/students/:id/release-session',auth,admin,asyncRoute(async(req,res)=>{
  if(!ObjectId.isValid(req.params.id))return err(res,400,'Invalid ID');
  const result=await c('users').updateOne({_id:new ObjectId(req.params.id),role:'student'},{
    $set:{loginSession:null,login_session_released_at:new Date(),login_session_released_by:uid(req.user)},
    $inc:{tokenVersion:1},
  });
  if(!result.matchedCount)return err(res,404,'Student not found');
  res.json({success:true});
}));
app.delete('/api/admin/dashboard-data',auth,admin,asyncRoute(async(req,res)=>{for(const name of ['login_logs','alerts','completions'])await c(name).deleteMany({});res.json({success:true});}));
app.post('/api/admin/test-response-mail',auth,admin,(req,res)=>err(res,501,'Email provider is not configured'));
secure('/api/admin/full-analytics',async(req,res)=>{const filter={};if(req.query.exam_id)filter.exam_id=clean(req.query.exam_id);if(/^\d{4}-\d{2}-\d{2}$/.test(req.query.date||'')){const d=new Date(req.query.date+'T00:00:00Z');filter.created_at={$gte:d,$lt:new Date(d.getTime()+86400000)};}const rows=await c('results').find(filter,{projection:{review:0}}).sort({created_at:-1}).limit(5000).toArray();const bins=[0,0,0,0,0],counts=new Map();for(const r of rows){bins[Math.max(0,Math.min(4,Math.floor(r.percentage/20)))]++;counts.set(r.exam,(counts.get(r.exam)||0)+1);}res.json({analytics:{totalAttempts:rows.length},scoreDistribution:bins.map((value,i)=>({range:`${i*20}-${i===4?100:i*20+19}%`,value})),attemptsPerExam:[...counts].map(([exam_name,attempts])=>({exam_name,attempts})),topStudents:[...rows].sort((a,b)=>b.score-a.score).slice(0,10).map(r=>({name:r.name,score:r.score,exam:r.exam})),recentSubmissions:rows.slice(0,20).map(r=>({name:r.name,exam:r.exam,score:r.score,created_at:r.created_at}))});});
io.use(async(socket,next)=>{
  try{
    const u=await getUser(socket.handshake.auth?.token||'');
    if(!u)return next(new Error('Unauthorized'));
    socket.user=u;
    next();
  }catch{next(new Error('Session verification unavailable'));}
});
io.on('connection',socket=>{
  if(socket.user.role==='admin')socket.join('admins');

  async function recordAlert(payload){
    if(socket.user.role!=='student')return;
    const type=clean(payload?.type).slice(0,40);
    if(!type)return;
    try{
      const user=await getUser(socket.handshake.auth?.token||'');
      if(user?.role!=='student')return socket.disconnect(true);
      const examId=clean(payload?.exam_id).slice(0,100);
      const exam=examId ? await c('exams').findOne({id:examId},{projection:{title:1}}) : null;
      const details={
        type,
        message:typeof payload?.message==='string' ? payload.message.slice(0,120) : type,
        exam_title:exam?.title,
        risk:Math.min(100,Math.max(0,Number(payload?.risk)||0)),
        total:Math.min(100,Math.max(0,Number(payload?.total)||0))
      };
      await c('alerts').insertOne({id:id(),user_id:uid(user),name:user.name,event_type:type,details,created_at:new Date()});
      io.to('admins').emit('cheating-alert',{type});
    }catch(error){console.error('Could not record proctoring alert',error.message);}
  }

  socket.on('cheating-detected',recordAlert);
  socket.on('cheating-alert',recordAlert);
});

// KCDI secure online compiler API

const compilerIpRate = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res) => {
    return err(res, 429,
      'Too many compiler requests. Please try again shortly.');
  }
});

const compilerStudentRate = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: req => String(uid(req.user)),
  handler: (req, res) => {
    return err(res, 429,
      'Maximum 10 compiler requests per minute. Please wait.');
  }
});

app.post(
  '/api/compiler/run',

  compilerIpRate,

  auth,

  (req, res, next) => {
    if (req.user.role !== 'student') {
      return err(res, 403, 'Student access required');
    }

    if (!uid(req.user)) {
      return err(res, 401, 'Invalid student identity');
    }

    next();
  },

  compilerStudentRate,

  asyncRoute(async (req, res) => {
    res.set('Cache-Control', 'no-store');

    if (process.env.COMPILER_ENABLED !== 'true') {
      return err(res, 503,
        'Online compiler is temporarily unavailable.');
    }

    const body = req.body;

    if (
      !body ||
      typeof body !== 'object' ||
      Array.isArray(body)
    ) {
      return err(res, 400, 'Invalid compiler request');
    }

    try {
      const result = await runCompiler({
        userId: uid(req.user),
        language: body.language,
        code: body.code,
        stdin: body.stdin
      });

      return res.status(200).json(result);

    } catch (error) {
      const allowedStatuses = [
        400, 401, 403, 429, 502, 503, 504
      ];

      const status = allowedStatuses.includes(error.status)
        ? error.status
        : 500;

      return err(
        res,
        status,
        status === 500
          ? 'Compiler execution failed.'
          : error.message
      );
    }
  })
);

// End KCDI secure online compiler API

app.use('/api',(req,res)=>err(res,404,'API endpoint not found'));
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../frontend');app.use(staticWithWebp(root,{index:'index.html',dotfiles:'deny'}));
app.get('*',(req,res)=>res.sendFile(path.join(root,'index.html')));
app.use((e,req,res,next)=>{console.error(e);err(res,e.status|| (e.code==='LIMIT_FILE_SIZE'?413:500),e.status?e.message:'Request failed');});
async function installSoftwareInterviewMocks(){
  const migrationId='software-interview-mocks-v1';
  const migrations=c('content_migrations');
  if(await migrations.findOne({_id:migrationId}))return;
  const papers=buildSoftwareInterviewMocks();
  await mongo.withSession(session=>session.withTransaction(async()=>{
    if(await migrations.findOne({_id:migrationId},{session}))return;
    const now=new Date();
    const exams=[];
    const questions=[];
    for(const {questions:items,...exam} of papers){
      exams.push({...exam,question_count:items.length,created_at:now});
      for(const item of items)questions.push(normalizeQuestion(item,exam.id));
    }
    await c('exams').insertMany(exams,{session});
    await c('questions').insertMany(questions,{session});
    await migrations.insertOne({_id:migrationId,created_at:now},{session});
  }));
}
await installSoftwareInterviewMocks();
async function upgradeFreeSoftwareInterviewMocks(){
  const migrationId='software-interview-free-first-six-v1';
  const migrations=c('content_migrations');
  if(await migrations.findOne({_id:migrationId}))return;
  await mongo.withSession(session=>session.withTransaction(async()=>{
    if(await migrations.findOne({_id:migrationId},{session}))return;
    const exams=c('exams');
    const questions=c('questions');
    for(const {id:examId,duration,questions:items,...practice} of buildSoftwareInterviewFreePapers()){
      const exam=await exams.findOne({id:examId,mock:'01',is_archived:{$ne:true}},{session});
      if(!exam||!isSoftwareInterviewType(exam.type))throw new Error(`Missing free interview mock ${examId}`);
      const previous=await questions.find({exam_id:examId},{session}).sort({created_at:1,_id:1}).toArray();
      await c('software_interview_previous_papers').insertOne({_id:examId,exam,questions:previous},{session});
      await questions.deleteMany({exam_id:examId},{session});
      await questions.insertMany(items.map(item=>normalizeQuestion(item,examId)),{session});
      await exams.updateOne({_id:exam._id},{
        $set:{duration,question_count:items.length,total_marks:items.length,
          interview_practice:practice,interview_practice_published_at:new Date()},
        $inc:{question_revision:1},
      },{session});
    }
    await migrations.insertOne({_id:migrationId,created_at:new Date()},{session});
  }));
}
await upgradeFreeSoftwareInterviewMocks();
async function publishInfosysSampleMock(){
  const migrationId='infosys-sample-pattern-mock-v1';
  const migrations=c('content_migrations');
  if(await migrations.findOne({_id:migrationId}))return;
  const mock=JSON.parse(readFileSync(new URL('./infosys-sample-pattern-mock.json',import.meta.url),'utf8'));
  await mongo.withSession(session=>session.withTransaction(async()=>{
    if(await migrations.findOne({_id:migrationId},{session}))return;
    const exams=c('exams');
    const questions=c('questions');
    const exam=await exams.findOne({id:'software-interview-infosys-01',mock:'01'},{session});
    if(!exam||exam.is_archived||accessType(exam)!=='free')throw new Error('Infosys Mock 01 unavailable');
    const filter={exam_id:exam.id};
    const previous=await questions.find(filter,{session}).sort({created_at:1,_id:1}).toArray();
    const next=mock.questions.map(item=>normalizeQuestion(item,exam.id));
    const now=new Date();
    await c('software_interview_previous_papers').insertOne({_id:exam.id+':pre-sample',exam,questions:previous},{session});
    await questions.deleteMany(filter,{session});
    await questions.insertMany(next,{session});
    await exams.updateOne({_id:exam._id},{
      $set:{title:'Infosys HackWithInfy 2026 Sample Pattern Mock 01',duration:mock.duration,
        total_marks:next.length,question_count:next.length,interview_sample_published_at:now,
        interview_practice:{track:'HackWithInfy 2026 sample-pattern practice',tasks:mock.coding_practice,
          source:'https://www.infosys.com/careers/hackwithinfy/2026/sample-questions_hwi.pdf'}},
      $inc:{question_revision:1},
    },{session});
    await migrations.insertOne({_id:migrationId,created_at:now},{session});
  }));
}
await publishInfosysSampleMock();
async function removeAiToolsMockContent(){
  const migrationId='remove-ai-tools-mock-content-v1';
  const migrations=c('content_migrations');
  if(await migrations.findOne({_id:migrationId}))return;
  const category=/\bAI[ -]+Tools[ -]+and[ -]+Applications\b/i;
  await mongo.withSession(session=>session.withTransaction(async()=>{
    if(await migrations.findOne({_id:migrationId},{session}))return;
    const exams=c('exams');
    const matches=await exams.find({$or:[{type:category},{subject:category},{title:category}]},{session}).toArray();
    let deleted=0,archived=0;
    for(const exam of matches){
      const linked=await c('results').findOne({exam_id:exam.id},{session})||
        await c('sessions').findOne({exam_id:exam.id},{session})||
        await c('payments').findOne({exam_type:exam.type,mock:exam.mock||''},{session});
      if(linked||exam.id===LEGACY_FREE_EXAM_ID){
        await exams.updateOne({_id:exam._id},{$set:{is_archived:true,archive_updated_at:new Date()}},{session});
        archived++;
      }else{
        await c('questions').deleteMany({exam_id:exam.id},{session});
        await exams.deleteOne({_id:exam._id},{session});
        deleted++;
      }
    }
    await migrations.insertOne({_id:migrationId,deleted,archived,created_at:new Date()},{session});
  }));
}
await removeAiToolsMockContent();
// The original payment type remains valid for existing and pending approvals.
await c('exams').updateOne({
  id:'bc5d431a-ad3f-4458-af9c-196e5baa70f6',type:'dsc english school assistsants'
},{$set:{type:'dsc mathematics school assistants',legacy_payment_type:'dsc english school assistsants'}});
http.listen(PORT,'0.0.0.0',()=>console.log(`KCDHANUNJAY frontend + API listening on ${PORT}`));
