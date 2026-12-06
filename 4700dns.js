const fs = require('fs');
const dgram = require('dgram');
const dnsPacket = require('dns-packet');

let ttlGiven = null;
let originName = null;
let zoneFileMap = new Map();
let nameExistsMap = new Map();

let mainSocket = null;

let globalRootIp = null;
const otherServerPort = 60053;

let cacheTTMap = new Map();

function getParamsHelper(params) {
    let port = null;
    let ipRoot = null;
    let givenZoneFile = null;

    if(params[0] == '--port') {
        port = Number(params[1]);
    }
    else {
        port = 0;
    }

    givenZoneFile = params[params.length - 1];
    ipRoot = params[params.length - 2];
    
    return { port, ipRoot, givenZoneFile };
}

function soaHelper(soaExtract) {
    const name = originName;
    const mname = soaExtract.mname;
    const rname = soaExtract.rname;
    const minimum = Number(soaExtract.minimum);
    const serial = Number(soaExtract.serial);
    const retry = Number(soaExtract.retry);
    const refresh = Number(soaExtract.refresh);
    const expire = Number(soaExtract.expire);

    const soaObject = {
        name: name,
        type: "SOA",
        ttl: ttlGiven,
        data: 
        {
            mname: mname,
            rname: rname,
            serial: serial,
            retry: retry,
            refresh: refresh,
            expire: expire,
            minimum: minimum
        }
    }
    return soaObject;
}

function nsHelper(givenNSs) {
    let resultList = [];
    for(const eachNS of givenNSs) {
        let name = eachNS.name;
        if(name == "@") {
            name = originName;
        }
        else {
            name += "." + originName;
        }
        let hostName = eachNS.host;
        if(hostName[hostName.length - 1] !== ".") {
            hostName += "." + originName;
        }
        const NSObject = {
            name: name,
            type: "NS",
            ttl: ttlGiven,
            data: hostName
        }
        resultList.push(NSObject);
    }
    return resultList;
}

function aHelper(givenAs) {
    let resultList = [];
    for(const eachA of givenAs) {
        let name = eachA.name;
        if(name == "@") {
            name = originName;
        }
        else {
            name += "." + originName;
        }
        const AObject = {
            name: name,
            type: "A",
            ttl: ttlGiven,
            data: eachA.ip
        }
        resultList.push(AObject);
    }
    return resultList;
}

function cnameHelper(givenCNames) {
    let resultList = [];
    for(const eachCName of givenCNames) {
        let name = eachCName.name;
        if(name == "@") {
            name = originName;
        }
        else {
            name += "." + originName;
        }
        let switchedName = eachCName.alias;
        if(switchedName[switchedName.length - 1] !== ".") {
            switchedName += "." + originName;
        }
        const CNameObject = {
            name: name,
            type: "CNAME",
            ttl: ttlGiven,
            data: switchedName
        }
        resultList.push(CNameObject);
    }
    return resultList;
}

function mxHelper(givenMXs) {
    let resultList = [];
    for(const eachMX of givenMXs) {
        let name = eachMX.name;
        if(name == "@") {
            name = originName;
        }
        else {
            name += "." + originName;
        }
        let hostName = eachMX.host;
        if(hostName[hostName.length - 1] !== ".") {
            hostName += "." + originName;
        }
        const MXObject = {
            name: name,
            type: "MX",
            ttl: ttlGiven,
            data: 
            {
                preference: eachMX.preference,
                exchange: hostName
            }
        }
        resultList.push(MXObject);
    }
    return resultList;
}

function txtHelper(givenTxts) {
    let resultList = [];
    for(const eachTxt of givenTxts) {
        let name = eachTxt.name;
        if(name == "@") {
            name = originName;
        }
        else {
            name += "." + originName;
        }
        
        const text = eachTxt.txt.slice(1, eachTxt.txt.length - 1);
        const TxtObject = {
            name: name,
            type: "TXT",
            ttl: ttlGiven,
            data: Buffer.from(text)
        }
        resultList.push(TxtObject);
    }
    return resultList;
}


function addToMapHelper(record) {
    const key = record.name + "|" + record.type;
    if(!zoneFileMap.has(key)) {
        zoneFileMap.set(key, []);
    }
    zoneFileMap.get(key).push(record);
    nameExistsMap.set(record.name, true);
}

async function processZoneFile(givenZoneFile) {
    const zfHelper = await import("dns-zonefile");
    const processedZF = zfHelper.parse(fs.readFileSync(givenZoneFile, "utf8"));

    const originExtract = processedZF["$origin"];
    ttlGiven = Number(processedZF["$ttl"]);
    const soaExtract = processedZF["soa"];

    originName = originExtract;

    const processedSoa = soaHelper(soaExtract);

    const processedNS = nsHelper(processedZF["ns"]);

    const processedA = aHelper(processedZF["a"]);
    const processedCName = cnameHelper(processedZF["cname"]);
    const processedTxt = txtHelper(processedZF["txt"]);
    const processedMXs = mxHelper(processedZF["mx"]);

    addToMapHelper(processedSoa);

    for(const eachNS of processedNS) {
        addToMapHelper(eachNS);
    }
    for(const eachA of processedA) {
        addToMapHelper(eachA);
    }
    for(const eachCName of processedCName) {
        addToMapHelper(eachCName);
    }
    for(const eachMX of processedMXs) {
        addToMapHelper(eachMX);
    }
    for(const eachTxt of processedTxt) {
        addToMapHelper(eachTxt);
    }
}

function addDotToNameHelper(questions) {
    let resultList = [];
    for(const eachQuestion of questions) {
        const questionObject = {
            name: fixNameHelper(eachQuestion.name),
            type: eachQuestion.type
        }
        resultList.push(questionObject);
    }
    return resultList;
}

function fixNameHelper(name) {
    let fixedName = name.toLowerCase();
    if(fixedName[fixedName.length - 1] !== ".") {
        fixedName += ".";
    }
    return fixedName;
}

function recordsHelper(records) {

    let resultList = [];
    for(const eachRecord of records) {
        if(eachRecord.type === "OPT") {
            continue;
        }

        let data = eachRecord.data;
        if(eachRecord.type === "NS" || eachRecord.type === "CNAME") {
            data = fixNameHelper(eachRecord.data);
        }
        else if(eachRecord.type === "MX") {
            data = 
            {
                preference: eachRecord.data.preference,
                exchange: fixNameHelper(eachRecord.data.exchange)
            }
        }

        const recordObject = {
            name: fixNameHelper(eachRecord.name),
            type: eachRecord.type,
            ttl: eachRecord.ttl,
            data: data
        }
        resultList.push(recordObject);
    }
    return resultList;
}

function convertReceivedPacket(data) {
    let qr = null;
    if(data.flag_qr == true) {
        qr = 1;
    }
    else {
        qr = 0;
    }
    let aa = null;
    if(data.flag_aa == true) {
        aa = 1;
    }
    else {
        aa = 0;
    }
    let tc = null;
    if(data.flag_tc == true) {
        tc = 1;
    }
    else {
        tc = 0;
    }
    let rd = null;
    if(data.flag_rd == true) {
        rd = 1;
    }
    else {
        rd = 0;
    }
    let ra = null;
    if(data.flag_ra == true) {
        ra = 1;
    }
    else {
        ra = 0;
    }
    let rcode = null;
    if(data.rcode == "NOERROR") {
        rcode = 0;
    }
    else if(data.rcode == "SERVFAIL") {
        rcode = 2;
    }
    else if(data.rcode == "NXDOMAIN") {
        rcode = 3;
    }
    else {
        rcode = 5;
    }

    const updatedQuestions = addDotToNameHelper(data.questions);

    const updatedAnswers = recordsHelper(data.answers);
    const updatedAuthority = recordsHelper(data.authorities);
    const updatedAdditional = recordsHelper(data.additionals);
    

    let updatedPacket =  {
        id: data.id,
        qr: qr,
        aa: aa,
        tc: tc,
        rd: rd,
        ra: ra,
        opcode: 0,
        rcode: rcode,
        questions: updatedQuestions,
        answers: updatedAnswers,
        authority: updatedAuthority,
        additional: updatedAdditional
    }
    return updatedPacket;
}

function questionPacketHelper(name, type) {
    const randomId = Math.floor(Math.random() * 65536);

    const questionPacket = {
        id: randomId,
        qr: 0,
        aa: 0,
        tc: 0,
        rd: 0,
        ra: 0,
        opcode: 0,
        rcode: 0,
        questions: [ { name: name, type: type } ],
        answers: [],
        additional: [],
        authority: []
    }
    return questionPacket;
}

async function searchRoundHelper(questionName, questionType) {
    let currentIp = globalRootIp;
    let currentZone = null;

    for(let currentTry = 0; currentTry < 10; currentTry++) {
        let currentReply = await loopOtherServer(currentIp, questionName, questionType);

            if(currentReply === null) {
            return null;
        }

        bailiwickHelper(currentReply, currentZone);

        if(currentReply.answers.length !== 0) {
            return currentReply;
        }
        else {
            if(currentReply.authority.length == 0) {
                return currentReply;
            }
            else {
                const authorityRds = currentReply.authority;
                const additionalRds = currentReply.additional;

                if(questionType == "NS") {
                    const matchtNameArray = [];
                    for(const eachAuthorityRd of authorityRds) {
                        if(eachAuthorityRd.type !== "NS") {
                            continue;
                        }
                        else {
                            if(eachAuthorityRd.name === questionName) {
                                matchtNameArray.push(eachAuthorityRd);
                            }
                        }
                    }
                    if(matchtNameArray.length !== 0) {
                        currentReply.answers = matchtNameArray;
                        currentReply.authority = [];
                        return currentReply;
                    }
                    else {
                        return null;
                    }
                }

                let foundNextIp = false;
                let foundNs = false;
                for(const eachAuthorityRd of authorityRds) {
                    const currentType = eachAuthorityRd.type;
                    if(currentType !== "NS") {
                        continue;
                    }
                    foundNs = true;
                    const differentName = eachAuthorityRd.data;

                    for(const eachAdditionalRd of additionalRds) {
                        if(eachAdditionalRd.type !== "A") {
                            continue;
                        }
                        if(eachAdditionalRd.name !== differentName) {
                            continue;
                        }
                        else {
                            const nextIp = eachAdditionalRd.data;
                            currentIp = nextIp;
                            currentZone = eachAuthorityRd.name;
                            foundNextIp = true;
                            break;
                        }
                    }
                    if(foundNextIp) {
                        break;
                    }
                }
                if(foundNextIp === false) {
                    if(foundNs) {
                        return null;
                    }
                    return currentReply;
                }
            }
        }


    }
    return null;
}

function bailiwickHelper(currentReply, rootName) {

    const filteredAnswers = [];
    const filteredAuthority = [];
    const filteredAdditional = [];
    
    if(currentReply.answers.length !== 0) {
        for(const eachAnswer of currentReply.answers) {
            if(eachAnswer.name == rootName) {
                filteredAnswers.push(eachAnswer);
            }
            else if(eachAnswer.name.endsWith("." + rootName)) {
                filteredAnswers.push(eachAnswer);
            }
            else if(rootName == null) {
                filteredAnswers.push(eachAnswer);
            }
            else {
                continue;
            }
        }
    }
    if(currentReply.authority.length !== 0) {
        for(const eachAuthority of currentReply.authority) {
            if(eachAuthority.name == rootName) {
                filteredAuthority.push(eachAuthority);
            }
            else if(eachAuthority.name.endsWith("." + rootName)) {
                filteredAuthority.push(eachAuthority);
            }
            else if(rootName == null) {
                filteredAuthority.push(eachAuthority);
            }
            else {
                continue;
            }
        }
    }
    if(currentReply.additional.length !== 0) {
        for(const eachAdditional of currentReply.additional) {
            if(eachAdditional.name == rootName) {
                filteredAdditional.push(eachAdditional);
            }
            else if(eachAdditional.name.endsWith("." + rootName)) {
                filteredAdditional.push(eachAdditional);
            }
            else if(rootName == null) {
                filteredAdditional.push(eachAdditional);
            }
            else {
                continue;
            }
        }
    }
    currentReply.answers = filteredAnswers;
    currentReply.authority = filteredAuthority;
    currentReply.additional = filteredAdditional;
    return currentReply;
}

function checkCacheHelper(key) {

    if(cacheTTMap.has(key)) {
        const cacheRecord = cacheTTMap.get(key);
        const currentTime = Date.now();

        if(currentTime < cacheRecord.livedTime) {
            let timeDiff = cacheRecord.livedTime - currentTime;
            let timeAsSec = Math.floor(timeDiff / 1000);


            if(timeAsSec < 1) {  
                timeAsSec = 1;
            }
            const cachedAnswers = [];

            for(const eachAnswer of cacheRecord.answers) {
                cachedAnswers.push({ 
                    name: eachAnswer.name, 
                    type: eachAnswer.type, 
                    ttl: timeAsSec, data: 
                    eachAnswer.data });
            }
            return { 

                answers: cachedAnswers, 
                rcode: cacheRecord.rcode, 
                authority: cacheRecord.authority, 
                additional: cacheRecord.additional 
            };

        }
        else {
            cacheTTMap.delete(key);
            return;
        }

    }
}

async function recurseHelper(questionName, questionType) {
    let currentName = questionName;
    let answerList = [];
    let lastReply = null;

    //check if cacheTTLMap has the record
    const searchedKey = questionName + "|" + questionType;
    const cachedReply = checkCacheHelper(searchedKey);
    if(cachedReply) {
        return cachedReply;
    }


    for(let currentRound = 0; currentRound < 10; currentRound++) {
        const currentReply = await searchRoundHelper(currentName, questionType);
        if(currentReply === null) {
            return null;
        }
        lastReply = currentReply;



        for(const eachAnswer of currentReply.answers) {
            answerList.push(eachAnswer);
        }

        if(currentReply.answers.length === 0) {
            break;
        }

        //case where client ask for A record and then next round it retuns a CNAME record so keep searching
        const lastAnswer = currentReply.answers[currentReply.answers.length - 1];
        if(lastAnswer.type == "CNAME" && questionType !== "CNAME") {
            currentName = lastAnswer.data;
        }
        else {
            break;
        }
    }

    lastReply.answers = answerList;

    if(lastReply.rcode === 0 && answerList.length !== 0) {

        let smallestTime = Number.MAX_SAFE_INTEGER;

        for(let i = 0; i < answerList.length; i++) {
            const currentAns = answerList[i];
            if(currentAns.ttl < smallestTime) {
                smallestTime = currentAns.ttl;
                
            }
        }

        const timeAsMilli = smallestTime * 1000;
        
        const cacheObj = {
            answers: answerList,
            authority: lastReply.authority,
            additional: lastReply.additional,
            rcode: lastReply.rcode,
            livedTime: Date.now() + timeAsMilli
        }

        cacheTTMap.set(searchedKey, cacheObj);
        
    }

    return lastReply;
}

async function  loopOtherServer(otherServerIp, questionName, questionType) {

    for(let currentTry = 0; currentTry < 10; currentTry++) {
        const response = await contactOtherServer(otherServerIp, questionName, questionType);
        if(response !== null) {
            return response;
        }
    }
    return null;
}

function contactOtherServer(otherServerIp, name, type) {
    return new Promise((resolve, reject) => {
        const otherSocket = dgram.createSocket("udp4");

        let assignedId = null;

        let doneOrNot = false;
        let timer = null;

        const finishHelper = (result) => {
            if(doneOrNot) {
                return;
            }
            doneOrNot = true;
            clearTimeout(timer);
            otherSocket.close();

            resolve(result);
        };

        otherSocket.on("message", (data, remote) => {
            try {
                if(remote.address !== otherServerIp || remote.port !== otherServerPort) {
                    return;
                }
                const decodedPacket = dnsPacket.decode(data);

                const processedPacket = convertReceivedPacket(decodedPacket);
                if(processedPacket.id !== assignedId) {
                    return;
                }
                if(processedPacket.qr !== 1) {
                    return;
                }
                const questionName = processedPacket.questions[0].name;
                const questionType = processedPacket.questions[0].type;

                if(questionName !== name || questionType !== type) {
                    return;
                }


                if(processedPacket.tc == 1) {
                    finishHelper(null);
                }
                else {
                    finishHelper(processedPacket);
                }
            }

            catch (error) {
                return;
            }
        });

        otherSocket.on("error", (error) => {
            finishHelper(null);
        });

        const questionPacket = questionPacketHelper(name, type);
        assignedId = questionPacket.id;
        const questionBytes = encodePacketHelper(questionPacket);

        timer = setTimeout(() => {
            finishHelper(null);
        }, 1500);

        otherSocket.send(questionBytes, otherServerPort, otherServerIp);
    });
}

async function processPacketHelper(data) {

    const updatedPacket = convertReceivedPacket(data);
    
    const updatedQuestions = updatedPacket.questions;

    updatedPacket.qr = 1;
    updatedPacket.ra = 1;

    const firstQuestion = updatedQuestions[0];
    let originWithDot = "." + originName;
    const key = firstQuestion.name + "|" + firstQuestion.type;

    if(firstQuestion.type == "A") {
        if(firstQuestion.name === originName || firstQuestion.name.endsWith(originWithDot)) {
            //search if it has a cname record
            if(zoneFileMap.has(firstQuestion.name + "|" + "CNAME")) {
                const cnameRecord = zoneFileMap.get(firstQuestion.name + "|" + "CNAME")[0];
                updatedPacket.aa = 1;
                updatedPacket.answers.push(cnameRecord);
                if(cnameRecord.data.endsWith(originWithDot) && zoneFileMap.has(cnameRecord.data + "|" + "A")) {
                    for(const eachRecord of zoneFileMap.get(cnameRecord.data + "|" + "A")) {
                        updatedPacket.answers.push(eachRecord);
                    }
                }
            }
        }
    }



    if(firstQuestion.name !== originName && !firstQuestion.name.endsWith(originWithDot)) {
        //test for recursion
        let recurseResult = null;
        if(updatedPacket.rd === 1) {
            recurseResult = await recurseHelper(firstQuestion.name, firstQuestion.type);
        }
        if(recurseResult === null) {
        updatedPacket.rcode = 2;
        }
        //update packet with recurse result + update flags
        else {
            updatedPacket.answers = recurseResult.answers;
            updatedPacket.additional = recurseResult.additional;
            updatedPacket.authority = recurseResult.authority;
            updatedPacket.aa = 0;
            updatedPacket.rcode = recurseResult.rcode;
        }
    }
    else if(zoneFileMap.has(key)) {
        updatedPacket.aa = 1
        for(const eachRecord of zoneFileMap.get(key)) {
            updatedPacket.answers.push(eachRecord);
        }
        //ns case
        if(firstQuestion.type == "NS") {
            for(const eachRecord of zoneFileMap.get(key)) {
                const aRecords = zoneFileMap.get(eachRecord.data + "|" + "A");
                    for(const eachARecord of aRecords) {
                        updatedPacket.additional.push(eachARecord);
                    }
            }
            if(firstQuestion.name !== originName) {
                updatedPacket.authority = updatedPacket.answers;
                updatedPacket.answers = [];
            }
        }
    }
    else {
        updatedPacket.aa = 1;
        if(updatedPacket.answers.length === 0 && !nameExistsMap.has(firstQuestion.name)) {
            updatedPacket.rcode = 3;
        }
    }

    return updatedPacket;

}

//turn my packet object into the bytes that i can send
function encodePacketHelper(packet) {
    let flags = 0;
    let rcodeBits = packet.rcode; // transform to bits
    let aaBits = packet.aa; // transform to bits
    if(packet.aa === 1) {
        aaBits = dnsPacket.AUTHORITATIVE_ANSWER;
    }
    let rdBits = packet.rd; // transform to bits
    if(packet.rd === 1) {
        rdBits = dnsPacket.RECURSION_DESIRED;
    }
    let raBits = packet.ra; // transform to bits
    if(packet.ra === 1) {
        raBits = dnsPacket.RECURSION_AVAILABLE;
    }
    //combine the bits

    flags = rcodeBits + aaBits + rdBits + raBits;

    let packetType = null;
    if(packet.qr === 0) {
        packetType = "query";
    }
    else {
        packetType = "response";
    }

    return dnsPacket.encode({
        id: packet.id,
        type: packetType,
        flags: flags,
        questions: packet.questions,
        answers: packet.answers,
        additionals: packet.additional,
        authorities: packet.authority
    });
}

function sendErrorHelper(decodedPacket, rcodeNumber, remote) {
    const errorPacket = convertReceivedPacket(decodedPacket);
    errorPacket.qr = 1;
    errorPacket.ra = 1;
    errorPacket.rcode = rcodeNumber;
    mainSocket.send(encodePacketHelper(errorPacket), remote.port, remote.address);
}

function rcodeHelper(packet) {
    packet.rcode = 5;
    packet.ra = 1;
    return packet;
}

function setServfailHelper(packet) {
    packet.rcode = 2;
    packet.ra = 1;
    return packet;
}

async function handleMessageHelper(data, remote) {
    let decodedPacket = null;
    try {
        decodedPacket = dnsPacket.decode(data);

        if(remote.address !== "127.0.0.1") {
            const processedPacket = convertReceivedPacket(decodedPacket);
            const changedRcode = rcodeHelper(processedPacket);

            mainSocket.send(encodePacketHelper(changedRcode), remote.port, remote.address);
            return;
        }

        if(decodedPacket.type === "response") {
            return;
        }


        if(decodedPacket.questions.length === 0) {
            return;
        }

        const questionLenth = decodedPacket.questions.length;
        if(questionLenth > 1) {
            const processedPacket = convertReceivedPacket(decodedPacket);
            const setServfail = setServfailHelper(processedPacket);

            mainSocket.send(encodePacketHelper(setServfail), remote.port, remote.address);
            return;
        }

        const processedPacket = await processPacketHelper(decodedPacket);
        const encodedPacket = encodePacketHelper(processedPacket);

        mainSocket.send(encodedPacket, remote.port, remote.address);
    }
    catch (error) {
        console.error(error);
    }
}

async function main() {

    const params = process.argv.slice(2);
    const { port, ipRoot, givenZoneFile } = getParamsHelper(params);

    globalRootIp = ipRoot;

    await processZoneFile(givenZoneFile);

    mainSocket = dgram.createSocket("udp4");
    mainSocket.on("message", async (data, remote) => {
        handleMessageHelper(data, remote);
    });

    mainSocket.bind(port, "127.0.0.1", () => {
        console.log("Bound to port " + mainSocket.address().port);
    });
    

}

main();
